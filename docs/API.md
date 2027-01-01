# MyCashback API（v2.0.0）

> 本文件由 `npm run docs:api` 依 `docs/openapi.js` 自動產生，請勿手動修改。App 內「設定 → API 串接文件」與 `GET /api/docs/openapi.json` 使用同一份來源。

信用卡回饋、交易紀錄與點數管理 API。所有日期計算以伺服器時區（APP_TIMEZONE，預設 Asia/Taipei）為準。

## 認證
- **API 金鑰**（外部串接）：在 App「設定 → API 金鑰」建立，呼叫時帶 `Authorization: Bearer <token>`（或 `X-API-Key: <token>`）。可用於 `/api/external/*`、`/api/ingest/*`、`/mcp`，以及 `GET /api/tags/cards`、`GET /api/tags/payment-methods`。每把金鑰每分鐘最多 300 次請求。
- **金鑰權限**：`full` 讀取與回報；`read` 只能讀取；`lists` 只能讀卡片與支付清單。權限不足回 403 `INSUFFICIENT_SCOPE`。
- **Session Cookie**（App 內部）：登入後瀏覽器自動帶 `session` Cookie。其餘 `/api/*` 都屬此類，外部程式請改用上面的 API 金鑰端點。

## 錯誤格式
所有錯誤皆為 `{ "error": "代碼", "message": "說明" }`，請以 `error` 代碼判斷。

## 金額
回饋以精確十進位計算（不會有浮點誤差），依活動設定的捨入方式與小數位數處理。

## 目錄

- [外部串接：共用清單](#外部串接共用清單)（3）
- [外部串接：回報交易](#外部串接回報交易)（5）
- [外部串接：回報權益](#外部串接回報權益)（2）
- [外部串接：查詢](#外部串接查詢)（8）
- [外部串接：Claude](#外部串接claude)（1）
- [首頁](#首頁)（1）
- [回饋活動](#回饋活動)（9）
- [回饋核對](#回饋核對)（6）
- [交易紀錄](#交易紀錄)（7）
- [API 金鑰](#api-金鑰)（4）
- [點數](#點數)（20）
- [卡片與支付方式](#卡片與支付方式)（11）
- [卡片權益](#卡片權益)（16）
- [AI](#ai)（8）
- [匯出](#匯出)（2）
- [推播](#推播)（2）
- [登入](#登入)（3）
- [系統](#系統)（5）

## 外部串接：共用清單

卡片與支付方式只在 MyCashback 維護，其他工具用 API 金鑰讀取。

### `GET /api/external/lists` — 卡片與支付方式清單（一次取得）

**認證**：API 金鑰

MyCashback 是唯一要維護的清單，其他工具讀這個端點同步即可。任何權限的金鑰都能用。

- 請以 `id` 當對應鍵：改名不影響，回報交易時也可以直接帶 `cardId` / `paymentMethodId`。
- 停用的卡片與支付方式預設不列出。
- 清單沒變時 `version` 與 `ETag` 都不變：下次帶 `If-None-Match: <ETag>` 會回 **304**（沒有內容），適合定時同步。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `archived` | query | string | 1=也列出停用的（active 為 false）（1） |
| `usage` | query | string | 1=附交易筆數與最近使用時間，並依使用次數排序（1） |
| `format` | query | string | names=只回名稱陣列，方便捷徑做選單（names） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `version` | string | 清單版本，內容有變才會變 |
| `cards` | MasterCard[] |  |
| `paymentMethods` | MasterPaymentMethod[] |  |

```json
{
  "version": "9f2c51aa07de4b13",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "aliases": [
        "Pi卡"
      ],
      "color": "hsl(210,70%,55%)",
      "imageUrl": "https://example.com/uploads/cards/pi.png",
      "note": null,
      "active": true,
      "updatedAt": "2026-11-10T02:00:00.000Z",
      "kind": "credit",
      "issuer": "玉山銀行",
      "network": "jcb",
      "tier": "precious",
      "tierLabel": "JCB 晶緻卡",
      "lastFour": "1234",
      "statementDay": 5,
      "dueDay": 20
    }
  ],
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "aliases": [
        "LINEPAY"
      ],
      "color": "hsl(140,70%,55%)",
      "imageUrl": null,
      "note": null,
      "active": true,
      "updatedAt": "2026-11-10T02:00:00.000Z"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/lists' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/payment-methods` — 支付方式清單

**認證**：API 金鑰

任何權限的金鑰都能用。清單沒變時 `version` 與 `ETag` 都不變：下次帶 `If-None-Match: <ETag>` 會回 **304**（沒有內容），適合定時同步。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `archived` | query | string | 1=也列出停用的（active 為 false）（1） |
| `usage` | query | string | 1=附交易筆數與最近使用時間，並依使用次數排序（1） |
| `format` | query | string | names=只回名稱陣列，方便捷徑做選單（names） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `version` | string | 清單版本 |
| `paymentMethods` | MasterPaymentMethod[] |  |

```json
{
  "version": "9f2c51aa07de4b13",
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "aliases": [
        "LINEPAY"
      ],
      "color": "hsl(140,70%,55%)",
      "imageUrl": null,
      "note": null,
      "active": true,
      "updatedAt": "2026-11-10T02:00:00.000Z"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/payment-methods' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/cards` — 卡片清單（可附回饋活動）

**認證**：API 金鑰

預設每張卡附上綁定的活動、完整條件與本期使用量。只要清單就帶 `events=none`；「只有清單」權限的金鑰一律不含活動。清單沒變時 `version` 與 `ETag` 都不變：下次帶 `If-None-Match: <ETag>` 會回 **304**（沒有內容），適合定時同步。（附活動時含產生時間，每次都不同。）

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `events` | query | string | none=不附活動（none） |
| `status` | query | string | 附哪些活動：active=未結束（含即將開始，預設）、ongoing=進行中、upcoming=即將開始、expired=已結束、all=全部（active / ongoing / upcoming / expired / all） |
| `archived` | query | string | 1=也列出停用的（active 為 false）（1） |
| `usage` | query | string | 1=附交易筆數與最近使用時間，並依使用次數排序（1） |
| `format` | query | string | names=只回名稱陣列，方便捷徑做選單（names） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間（附活動時） |
| `version` | string | 清單版本 |
| `cards` | MasterCard + object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "version": "9f2c51aa07de4b13",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "aliases": [
        "Pi卡"
      ],
      "color": "hsl(210,70%,55%)",
      "imageUrl": "https://example.com/uploads/cards/pi.png",
      "note": null,
      "active": true,
      "updatedAt": "2026-11-10T02:00:00.000Z",
      "kind": "credit",
      "issuer": "玉山銀行",
      "network": "jcb",
      "tier": "precious",
      "tierLabel": "JCB 晶緻卡",
      "lastFour": "1234",
      "statementDay": 5,
      "dueDay": 20,
      "events": [
        {
          "id": 12,
          "userId": 1,
          "title": "玉山 Pi 卡 LINE Pay 5%",
          "description": null,
          "note": "需登錄，名額 10 萬名",
          "startDate": "2026-10-01",
          "endDate": "2026-12-31",
          "cashbackPercent": "5.000",
          "cashbackFixed": null,
          "rewardType": "cash",
          "maxReward": "300.00",
          "minimumSpend": "200.00",
          "minimumSpendScope": "perTransaction",
          "cycleType": "monthly",
          "cycleAnchorDay": 1,
          "matchUnspecifiedPayment": false,
          "requireMerchantMatch": false,
          "merchantKeywords": null,
          "excludeMerchantMatch": true,
          "excludeMerchantKeywords": "繳費\n儲值",
          "rewardRounding": "round",
          "rewardCalcMode": "aggregate",
          "rewardPrecision": 0,
          "requiresRegistration": true,
          "registeredAt": "2026-10-02",
          "sourceUrl": "https://example.com/promo",
          "cards": [
            {
              "id": 1,
              "name": "玉山 Pi 卡",
              "imageUrl": null,
              "color": "hsl(210,70%,55%)",
              "network": "jcb"
            }
          ],
          "paymentMethods": [
            {
              "id": 3,
              "name": "LINE Pay",
              "imageUrl": null
            }
          ],
          "needsRegistration": false,
          "timing": {
            "phase": "active",
            "daysUntilStart": 0,
            "daysLeft": 46,
            "progress": 49.5,
            "cycle": {
              "start": "2026-11-01",
              "end": "2026-11-30",
              "resetDate": "2026-12-01",
              "length": 30,
              "daysLeft": 16,
              "progress": 46.7,
              "endsWithEvent": false
            }
          },
          "usage": {
            "cycleStart": "2026-10-31T16:00:00.000Z",
            "cycleEnd": "2026-11-30T16:00:00.000Z",
            "rewardKind": "percent",
            "usedAmount": 5000,
            "txnCount": 3,
            "excludedCount": 1,
            "qualifyingCount": null,
            "estimatedReward": 250,
            "potentialReward": 250,
            "cap": 300,
            "capReached": false,
            "capUsedPercent": 83.33,
            "remainingReward": 50,
            "remainingCapAmount": 990,
            "remainingCapTransactions": null,
            "minimumSpend": 200,
            "minimumSpendScope": "perTransaction",
            "thresholdMet": true,
            "remainingToThreshold": 0,
            "effectiveRate": 5,
            "rewardRounding": "round",
            "rewardCalcMode": "aggregate",
            "rewardPrecision": 0,
            "txnRewards": null
          },
          "createdAt": "2026-10-01T02:00:00.000Z",
          "updatedAt": "2026-10-02T02:00:00.000Z"
        }
      ]
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/cards' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

## 外部串接：回報交易

給記帳系統 / 自動化工具寫入交易，使用 API 金鑰認證。

### `POST /api/ingest/card-transactions` — 回報一筆刷卡交易

**認證**：API 金鑰

記帳系統每發生一筆交易就呼叫一次，系統會自動累計各回饋活動當期消費。

- **卡片對應**：cardName 完全相同 → 忽略大小寫/空白後比對名稱與「別名」 → cardLastFour 末四碼。
- **冪等**：帶 externalRef 時，重送同一筆會回 **200** 與原紀錄，不會重複建立；網路逾時可放心重試。
- **回應**會附上 matchedEvents（這筆會計入哪些活動）與 **reward**（這筆實際拿到多少回饋，已套用本期上限與門檻、多個活動自動加總）：`reward.hasReward` 有沒有回饋、`reward.amount` 數量、`reward.unit` / `reward.unitLabel` 單位（現金 / 點數）、`reward.eventsText` 回饋活動、`reward.text` 一行說明（例如「這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）」）。同時有現金與點數時 amount 為 null、unit 為 mixed，請看 `reward.totals`。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `cardId` | integer | 卡片 ID（取自清單 API；有帶就優先使用，改名也不受影響） |
| `cardName` | string | 卡片名稱；比對順序：完全相同 → 忽略大小寫/空白的名稱或別名 |
| `cardLastFour` | string | （選填）卡號末四碼；名稱對不到時改用末四碼比對 |
| `paymentMethodId` | integer \| null | （選填）支付方式 ID（取自清單 API；有帶就優先使用） |
| `paymentMethodName` | string \| null | （選填）支付方式名稱或別名；沒用電子支付就省略或傳 null / "" |
| `amount` * | number | 金額，大於 0 |
| `transactionAt` | string | 交易時間，ISO 8601 建議帶時區；省略=現在 |
| `note` | string \| null | 商家 / 備註（最多 255 字） |
| `latitude` | number \| null | 緯度 -90~90，需與 longitude 一起提供 |
| `longitude` | number \| null | 經度 -180~180 |
| `externalRef` | string \| null | 記帳系統自己的交易 ID（最多 120 字）；重送同一筆不會重複建立，也可用來更新/刪除 |

```json
{
  "cardName": "玉山 Pi 卡",
  "paymentMethodName": "LINE Pay",
  "amount": 1280,
  "transactionAt": "2026-11-15T13:05:00+08:00",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": "ledger-8831"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |
| `reward` | TransactionReward | 這筆交易實際拿到的回饋：依交易所在週期的已刷金額、上限、門檻計算，多個活動自動加總。同一期內依交易時間先後分配（上限先給較早的消費；累積門檻由跨過門檻的那筆拿到整期回饋），所以同一期每筆的 reward 加起來剛好等於該期應得回饋。 |

```json
{
  "id": 501,
  "cardId": 1,
  "card": {
    "id": 1,
    "name": "玉山 Pi 卡",
    "imageUrl": null,
    "network": "jcb",
    "color": "hsl(210,70%,55%)",
    "lastFour": "1234"
  },
  "paymentMethodId": 3,
  "paymentMethod": {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null
  },
  "amount": "1280.00",
  "transactionAt": "2026-11-15T05:05:00.000Z",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": "ledger-8831",
  "source": "api",
  "rawCardName": "玉山 Pi 卡",
  "rawPaymentMethodName": "LINE Pay",
  "matchedEvents": [
    {
      "id": 12,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "estimatedReward": 64,
      "matchedKeyword": null
    }
  ],
  "createdAt": "2026-11-15T05:05:01.000Z",
  "updatedAt": "2026-11-15T05:05:01.000Z",
  "reward": {
    "hasReward": true,
    "amount": 64,
    "unit": "cash",
    "unitLabel": "現金",
    "totals": [
      {
        "unit": "cash",
        "unitLabel": "現金",
        "amount": 64
      }
    ],
    "eventCount": 1,
    "eventsText": "玉山 Pi 卡 LINE Pay 5%",
    "text": "這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）",
    "events": [
      {
        "eventId": 12,
        "title": "玉山 Pi 卡 LINE Pay 5%",
        "rewardType": "cash",
        "unitLabel": "現金",
        "reward": 64,
        "status": "earned",
        "cycleStart": "2026-11-01",
        "cycleEnd": "2026-11-30",
        "cycleReward": 250,
        "cap": 300,
        "capReached": false,
        "remainingReward": 50,
        "thresholdMet": true,
        "remainingToThreshold": 0,
        "needsRegistration": false
      }
    ]
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `CARD_NAME_REQUIRED` | 沒有 cardName 也沒有 cardLastFour |
| 400 | `AMOUNT_INVALID` | amount 不是大於 0 的數字 |
| 400 | `TRANSACTION_AT_INVALID` | transactionAt 無法解析 |
| 400 | `LOCATION_INCOMPLETE` | 只給了 latitude 或 longitude 其中一個 |
| 400 | `LOCATION_INVALID` | 經緯度超出範圍 |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 422 | `CARD_NOT_FOUND` | 對不到卡片（回應附 knownCards 清單） |
| 422 | `PAYMENT_METHOD_NOT_FOUND` | 對不到支付方式（回應附 knownPaymentMethods 清單） |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X POST 'https://你的網域/api/ingest/card-transactions' \
  -H 'Authorization: Bearer mcb_你的金鑰' \
  -H 'Content-Type: application/json' \
  -d '{"cardName":"玉山 Pi 卡","paymentMethodName":"LINE Pay","amount":1280,"transactionAt":"2026-11-15T13:05:00+08:00","note":"全聯 信義店","latitude":25.033,"longitude":121.5654,"externalRef":"ledger-8831"}'
```

### `POST /api/ingest/card-transactions/batch` — 批次回報交易（最多 200 筆）

**認證**：API 金鑰

一次回報多筆（例如補登歷史資料）。每筆獨立處理，單筆失敗不影響其他筆；用 results[].status 判斷每筆結果。成功（created / duplicate）的每筆附 reward，格式同單筆回報；全部寫入後才計算，所以結果與 transactions 的排列順序無關，只看交易時間。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `transactions` * | IngestTransaction[] |  |

```json
{
  "transactions": [
    {
      "cardName": "玉山 Pi 卡",
      "amount": 1280,
      "transactionAt": "2026-11-15T13:05:00+08:00",
      "note": "全聯",
      "externalRef": "ledger-8831"
    },
    {
      "cardName": "不存在的卡",
      "amount": 50,
      "externalRef": "ledger-8832"
    }
  ]
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `created` | integer | 新增筆數 |
| `duplicates` | integer | externalRef 已存在而略過的筆數 |
| `errors` | integer | 失敗筆數 |
| `results` | object[] |  |

```json
{
  "created": 1,
  "duplicates": 0,
  "errors": 1,
  "results": [
    {
      "index": 0,
      "status": "created",
      "id": 501,
      "externalRef": "ledger-8831",
      "reward": {
        "hasReward": true,
        "amount": 64,
        "unit": "cash",
        "unitLabel": "現金",
        "totals": [
          {
            "unit": "cash",
            "unitLabel": "現金",
            "amount": 64
          }
        ],
        "eventCount": 1,
        "eventsText": "玉山 Pi 卡 LINE Pay 5%",
        "text": "這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）",
        "events": [
          {
            "eventId": 12,
            "title": "玉山 Pi 卡 LINE Pay 5%",
            "rewardType": "cash",
            "unitLabel": "現金",
            "reward": 64,
            "status": "earned",
            "cycleStart": "2026-11-01",
            "cycleEnd": "2026-11-30",
            "cycleReward": 250,
            "cap": 300,
            "capReached": false,
            "remainingReward": 50,
            "thresholdMet": true,
            "remainingToThreshold": 0,
            "needsRegistration": false
          }
        ]
      }
    },
    {
      "index": 1,
      "status": "error",
      "error": "CARD_NOT_FOUND",
      "message": "找不到名稱為「不存在的卡」的卡片…",
      "knownCards": [
        "玉山 Pi 卡"
      ]
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TRANSACTIONS_REQUIRED` | body 不是 { transactions: [...] } |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 413 | `BATCH_TOO_LARGE` | 超過 200 筆 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X POST 'https://你的網域/api/ingest/card-transactions/batch' \
  -H 'Authorization: Bearer mcb_你的金鑰' \
  -H 'Content-Type: application/json' \
  -d '{"transactions":[{"cardName":"玉山 Pi 卡","amount":1280,"transactionAt":"2026-11-15T13:05:00+08:00","note":"全聯","externalRef":"ledger-8831"},{"cardName":"不存在的卡","amount":50,"externalRef":"ledger-8832"}]}'
```

### `GET /api/ingest/card-transactions/{externalRef}` — 依 externalRef 查詢交易

**認證**：API 金鑰

確認某筆是否已回報成功；附 reward（這筆目前拿到多少回饋，格式同回報 API）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `externalRef` * | path | string | 回報時帶的 externalRef（URL encode） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |
| `reward` | TransactionReward | 這筆交易實際拿到的回饋：依交易所在週期的已刷金額、上限、門檻計算，多個活動自動加總。同一期內依交易時間先後分配（上限先給較早的消費；累積門檻由跨過門檻的那筆拿到整期回饋），所以同一期每筆的 reward 加起來剛好等於該期應得回饋。 |

```json
{
  "id": 501,
  "cardId": 1,
  "card": {
    "id": 1,
    "name": "玉山 Pi 卡",
    "imageUrl": null,
    "network": "jcb",
    "color": "hsl(210,70%,55%)",
    "lastFour": "1234"
  },
  "paymentMethodId": 3,
  "paymentMethod": {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null
  },
  "amount": "1280.00",
  "transactionAt": "2026-11-15T05:05:00.000Z",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": "ledger-8831",
  "source": "api",
  "rawCardName": "玉山 Pi 卡",
  "rawPaymentMethodName": "LINE Pay",
  "matchedEvents": [
    {
      "id": 12,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "estimatedReward": 64,
      "matchedKeyword": null
    }
  ],
  "createdAt": "2026-11-15T05:05:01.000Z",
  "updatedAt": "2026-11-15T05:05:01.000Z",
  "reward": {
    "hasReward": true,
    "amount": 64,
    "unit": "cash",
    "unitLabel": "現金",
    "totals": [
      {
        "unit": "cash",
        "unitLabel": "現金",
        "amount": 64
      }
    ],
    "eventCount": 1,
    "eventsText": "玉山 Pi 卡 LINE Pay 5%",
    "text": "這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）",
    "events": [
      {
        "eventId": 12,
        "title": "玉山 Pi 卡 LINE Pay 5%",
        "rewardType": "cash",
        "unitLabel": "現金",
        "reward": 64,
        "status": "earned",
        "cycleStart": "2026-11-01",
        "cycleEnd": "2026-11-30",
        "cycleReward": 250,
        "cap": 300,
        "capReached": false,
        "remainingReward": 50,
        "thresholdMet": true,
        "remainingToThreshold": 0,
        "needsRegistration": false
      }
    ]
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 404 | `NOT_FOUND` | 查無此 externalRef |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/ingest/card-transactions/ledger-8831' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `PUT /api/ingest/card-transactions/{externalRef}` — 依 externalRef 更新交易

**認證**：API 金鑰

部分更新：只會修改 body 有帶的欄位（例如記帳系統修正了金額或商家）。欄位定義同回報 API；回應的 reward 依修改後的內容重算。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `externalRef` * | path | string | 回報時帶的 externalRef（URL encode） |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `cardId` | integer | 卡片 ID（取自清單 API；有帶就優先使用，改名也不受影響） |
| `cardName` | string | 卡片名稱；比對順序：完全相同 → 忽略大小寫/空白的名稱或別名 |
| `cardLastFour` | string | （選填）卡號末四碼；名稱對不到時改用末四碼比對 |
| `paymentMethodId` | integer \| null | （選填）支付方式 ID（取自清單 API；有帶就優先使用） |
| `paymentMethodName` | string \| null | （選填）支付方式名稱或別名；沒用電子支付就省略或傳 null / "" |
| `amount` * | number | 金額，大於 0 |
| `transactionAt` | string | 交易時間，ISO 8601 建議帶時區；省略=現在 |
| `note` | string \| null | 商家 / 備註（最多 255 字） |
| `latitude` | number \| null | 緯度 -90~90，需與 longitude 一起提供 |
| `longitude` | number \| null | 經度 -180~180 |
| `externalRef` | string \| null | 記帳系統自己的交易 ID（最多 120 字）；重送同一筆不會重複建立，也可用來更新/刪除 |

```json
{
  "amount": 1180,
  "note": "全聯 信義店（修正）"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |
| `reward` | TransactionReward | 這筆交易實際拿到的回饋：依交易所在週期的已刷金額、上限、門檻計算，多個活動自動加總。同一期內依交易時間先後分配（上限先給較早的消費；累積門檻由跨過門檻的那筆拿到整期回饋），所以同一期每筆的 reward 加起來剛好等於該期應得回饋。 |

```json
{
  "id": 501,
  "cardId": 1,
  "card": {
    "id": 1,
    "name": "玉山 Pi 卡",
    "imageUrl": null,
    "network": "jcb",
    "color": "hsl(210,70%,55%)",
    "lastFour": "1234"
  },
  "paymentMethodId": 3,
  "paymentMethod": {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null
  },
  "amount": "1280.00",
  "transactionAt": "2026-11-15T05:05:00.000Z",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": "ledger-8831",
  "source": "api",
  "rawCardName": "玉山 Pi 卡",
  "rawPaymentMethodName": "LINE Pay",
  "matchedEvents": [
    {
      "id": 12,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "estimatedReward": 64,
      "matchedKeyword": null
    }
  ],
  "createdAt": "2026-11-15T05:05:01.000Z",
  "updatedAt": "2026-11-15T05:05:01.000Z",
  "reward": {
    "hasReward": true,
    "amount": 64,
    "unit": "cash",
    "unitLabel": "現金",
    "totals": [
      {
        "unit": "cash",
        "unitLabel": "現金",
        "amount": 64
      }
    ],
    "eventCount": 1,
    "eventsText": "玉山 Pi 卡 LINE Pay 5%",
    "text": "這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）",
    "events": [
      {
        "eventId": 12,
        "title": "玉山 Pi 卡 LINE Pay 5%",
        "rewardType": "cash",
        "unitLabel": "現金",
        "reward": 64,
        "status": "earned",
        "cycleStart": "2026-11-01",
        "cycleEnd": "2026-11-30",
        "cycleReward": 250,
        "cap": 300,
        "capReached": false,
        "remainingReward": 50,
        "thresholdMet": true,
        "remainingToThreshold": 0,
        "needsRegistration": false
      }
    ]
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `AMOUNT_INVALID` | amount 不是大於 0 的數字 |
| 400 | `TRANSACTION_AT_INVALID` | transactionAt 無法解析 |
| 400 | `LOCATION_INCOMPLETE` | 只給了 latitude 或 longitude 其中一個 |
| 400 | `LOCATION_INVALID` | 經緯度超出範圍 |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 404 | `NOT_FOUND` | 查無此 externalRef |
| 422 | `CARD_NOT_FOUND` | 對不到卡片（回應附 knownCards 清單） |
| 422 | `PAYMENT_METHOD_NOT_FOUND` | 對不到支付方式（回應附 knownPaymentMethods 清單） |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X PUT 'https://你的網域/api/ingest/card-transactions/ledger-8831' \
  -H 'Authorization: Bearer mcb_你的金鑰' \
  -H 'Content-Type: application/json' \
  -d '{"amount":1180,"note":"全聯 信義店（修正）"}'
```

### `DELETE /api/ingest/card-transactions/{externalRef}` — 依 externalRef 刪除交易

**認證**：API 金鑰

交易被取消或全額退款時呼叫，該筆將不再計入任何活動。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `externalRef` * | path | string | 回報時帶的 externalRef（URL encode） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `id` | integer | 被刪除的交易 ID |
| `externalRef` | string | externalRef |

```json
{
  "ok": true,
  "id": 501,
  "externalRef": "ledger-8831"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 404 | `NOT_FOUND` | 查無此 externalRef |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/ingest/card-transactions/ledger-8831' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

## 外部串接：回報權益

給 AI 助理 / 自動化工具更新卡片權益與搶到的結果，使用 API 金鑰認證。

### `POST /api/ingest/perks` — 新增 / 更新卡片權益

**認證**：API 金鑰

依 externalRef 判斷新增或更新，更新時沒帶的欄位保持不變。每一項各自成敗，結果在 `results`。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `perks` * | object[] |  |

```json
{
  "perks": [
    {
      "externalRef": "jcb-2027:feb-dining",
      "title": "極緻名席：2 月餐廳",
      "category": "dining",
      "cards": [
        "LINE Pay JCB 極緻卡"
      ],
      "openRule": {
        "dates": [
          "2027-02-03T11:00"
        ]
      },
      "quota": "30 組/月",
      "sourceKind": "official",
      "verifiedAt": "2027-01-29"
    }
  ]
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `created` | integer | 新增數 |
| `updated` | integer | 更新數 |
| `errors` | integer | 失敗數 |
| `results` | object[] |  |

```json
{
  "created": 1,
  "updated": 0,
  "errors": 0,
  "results": [
    {
      "index": 0,
      "status": "created",
      "id": 31,
      "externalRef": "jcb-2027:feb-dining",
      "title": "極緻名席：2 月餐廳"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `PERKS_REQUIRED` | body 格式錯誤 |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 413 | `BATCH_TOO_LARGE` | 單次最多 200 項 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X POST 'https://你的網域/api/ingest/perks' \
  -H 'Authorization: Bearer mcb_你的金鑰' \
  -H 'Content-Type: application/json' \
  -d '{"perks":[{"externalRef":"jcb-2027:feb-dining","title":"極緻名席：2 月餐廳","category":"dining","cards":["LINE Pay JCB 極緻卡"],"openRule":{"dates":["2027-02-03T11:00"]},"quota":"30 組/月","sourceKind":"official","verifiedAt":"2027-01-29"}]}'
```

### `POST /api/ingest/perk-claims` — 回報搶到 / 已使用

**認證**：API 金鑰

以權益的 externalRef 指定對象。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `externalRef` * | string | 權益的識別碼（必填） |
| `status` | string | claimed=搶到還沒用、used=已使用（兩者會佔次數）、missed=沒搶到、skipped=這次不搶（claimed / used / missed / skipped） |
| `openAt` | datetime | 對應哪一次開放（ISO 8601）；同一次開放再送一次會改寫結果 |
| `claimedAt` | datetime | 取得時間（預設開放時間，否則現在） |
| `quantity` | integer | 次數（預設 1） |
| `useBy` | date \| null | 使用期限；省略時依 useByRule 計算 |
| `note` | string \| null | 備註 |

```json
{
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "status": "claimed",
  "openAt": "2027-01-04T10:30:00+08:00"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `EXTERNAL_REF_REQUIRED` | 缺少 externalRef |
| 400 | `INVALID_OPEN_AT` | 這個時間沒有開放 |
| 400 | `NOT_OPEN_YET` | 還沒開放 |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 404 | `NOT_FOUND` | 找不到此權益 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X POST 'https://你的網域/api/ingest/perk-claims' \
  -H 'Authorization: Bearer mcb_你的金鑰' \
  -H 'Content-Type: application/json' \
  -d '{"externalRef":"jcb-eternity-2027:starbucks@2","status":"claimed","openAt":"2027-01-04T10:30:00+08:00"}'
```

## 外部串接：查詢

給捷徑、試算表、自建工具讀取資料，使用 API 金鑰認證。

### `GET /api/external/perks` — 卡片權益現況

**認證**：API 金鑰

接下來 45 天的開放時間、3 天內開放但還沒記錄結果的、搶到還沒用的，以及每項權益的剩餘次數與門檻進度。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `openings` | PerkOpening[] |  |
| `awaitingResult` | PerkOpening[] |  |
| `pending` | object[] |  |
| `perks` | Perk[] |  |

```json
{
  "generatedAt": "2027-01-05T00:00:00.000Z",
  "openings": [
    {
      "openAt": "2027-02-01T02:30:00.000Z",
      "perks": [
        {
          "id": 7,
          "title": "星巴克大杯指定飲品半價",
          "quota": "4,000 次/檔",
          "prep": "先註冊並綁定這張卡"
        }
      ]
    }
  ],
  "awaitingResult": [],
  "pending": [
    {
      "claimId": 3,
      "perkId": 7,
      "title": "星巴克大杯指定飲品半價",
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "useBy": "2027-01-31",
      "daysLeft": 26,
      "note": null
    }
  ],
  "perks": [
    {
      "id": 7,
      "externalRef": "jcb-eternity-2027:starbucks@2",
      "title": "星巴克大杯指定飲品半價",
      "category": "dining",
      "categoryLabel": "餐飲",
      "provider": "network",
      "cards": [
        {
          "id": 2,
          "name": "LINE Pay JCB 極緻卡",
          "issuer": "中國信託",
          "color": "hsl(210, 70%, 55%)",
          "imageUrl": null,
          "network": "jcb",
          "tierLabel": "JCB 極緻卡"
        }
      ],
      "detail": null,
      "threshold": "無",
      "quota": "4,000 次/檔",
      "prep": "先註冊並綁定這張卡",
      "openRule": {
        "days": [
          1,
          11,
          21
        ],
        "time": "10:30",
        "from": "2027-01-11",
        "dates": [
          "2027-01-04T10:30"
        ]
      },
      "openText": "每月 1、11、21 日 10:30 開放",
      "nextOpenAt": "2027-02-01T02:30:00.000Z",
      "limits": [
        {
          "count": 1,
          "per": "month"
        },
        {
          "count": 3,
          "per": "year"
        }
      ],
      "limitText": "每月 1 次、每年 3 次",
      "usage": [
        {
          "per": "month",
          "count": 1,
          "used": 1,
          "remaining": 0
        },
        {
          "per": "year",
          "count": 3,
          "used": 1,
          "remaining": 2
        }
      ],
      "exhausted": true,
      "spendRule": null,
      "spendText": null,
      "useByRule": "month_end",
      "startDate": "2027-01-01",
      "endDate": "2027-12-31",
      "phase": "active",
      "remind": true,
      "remindMinutes": 10,
      "bookUrl": null,
      "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
      "sourceKind": "official",
      "verifiedAt": "2026-12-31",
      "keywords": "星巴克",
      "note": null,
      "claims": [
        {
          "id": 3,
          "status": "claimed",
          "openAt": "2027-01-04T02:30:00.000Z",
          "quantity": 1,
          "claimedAt": "2027-01-04T02:30:00.000Z",
          "usedAt": null,
          "useBy": "2027-01-31",
          "note": null
        }
      ]
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/perks' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/recommend` — 刷哪張最划算

**認證**：API 金鑰

輸入金額（與商家），依每個進行中活動「本期已刷金額、上限、門檻、商家限定/排除」計算這筆消費能多拿多少回饋，回傳排序後的卡片 × 支付方式組合。

額外提供 `best.text` 一行文字，方便 iOS 捷徑 / Android Tasker 直接朗讀或顯示。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `amount` * | query | number | 消費金額（必填） |
| `merchant` | query | string | 商家名稱，用來比對商家限定 / 排除商家（例如「全聯」「CAMA」） |
| `cardId` | query | integer | 只考慮這張卡 |
| `paymentMethodId` | query | string | 只考慮這個支付方式；none=直接刷卡 |
| `at` | query | datetime | 以這個時間點計算（ISO 8601，預設現在） |
| `limit` | query | integer | 最多回傳幾個組合（1-50，預設 10） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `amount` | number | 消費金額 |
| `merchant` | string | 商家 |
| `at` | datetime | 以哪個時間點計算 |
| `consideredEvents` | integer | 納入評估的進行中活動數 |
| `options` | object[] |  |
| `split` | object \| null | 拆成幾筆付更划算時（多拿 10 元以上）才有；部分活動不允許拆單 |
| `perks` | object[] |  |
| `best` | object \| null |  |

```json
{
  "amount": 1000,
  "merchant": "全聯",
  "at": "2026-11-15T05:00:00.000Z",
  "consideredEvents": 6,
  "options": [
    {
      "cardId": 2,
      "card": {
        "id": 2,
        "name": "國泰 CUBE",
        "imageUrl": null,
        "color": null,
        "network": "visa"
      },
      "paymentMethodId": 3,
      "paymentMethod": {
        "id": 3,
        "name": "LINE Pay",
        "imageUrl": null
      },
      "totalReward": 30,
      "totalValue": 30,
      "effectiveRate": 3,
      "contributions": [
        {
          "eventId": 7,
          "title": "CUBE LINE Pay 3%",
          "rewardType": "point",
          "reward": 30,
          "cashbackPercent": 3,
          "cashbackFixed": null,
          "capBefore": null,
          "capReachedAfter": null,
          "remainingRewardAfter": null,
          "thresholdMetAfter": true,
          "remainingToThresholdAfter": 0,
          "needsRegistration": false,
          "merchantKeyword": null
        }
      ],
      "missed": []
    },
    {
      "cardId": 1,
      "card": {
        "id": 1,
        "name": "玉山 Pi 卡",
        "imageUrl": null,
        "color": null,
        "network": "jcb"
      },
      "paymentMethodId": null,
      "paymentMethod": null,
      "totalReward": 5,
      "totalValue": 5,
      "effectiveRate": 0.5,
      "contributions": [
        {
          "eventId": 12,
          "title": "玉山 5%",
          "rewardType": "cash",
          "reward": 5,
          "cashbackPercent": 5,
          "cashbackFixed": null,
          "capBefore": false,
          "capReachedAfter": true,
          "remainingRewardAfter": 0,
          "thresholdMetAfter": true,
          "remainingToThresholdAfter": 0,
          "needsRegistration": false,
          "merchantKeyword": null
        }
      ],
      "missed": [
        {
          "eventId": 15,
          "title": "全聯不回饋活動",
          "reason": "excludedMerchant",
          "keyword": "全聯",
          "minimumSpend": null
        }
      ]
    }
  ],
  "split": null,
  "perks": [],
  "best": {
    "text": "國泰 CUBE + LINE Pay：約回饋 30（3%）",
    "cardName": "國泰 CUBE",
    "paymentMethodName": "LINE Pay",
    "totalReward": 30,
    "effectiveRate": 3
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `AMOUNT_REQUIRED` | 沒有帶 amount |
| 400 | `INVALID_AMOUNT` | amount 不合法 |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/recommend?amount=1000' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/summary` — 總覽（同 App 首頁）

**認證**：API 金鑰

本月刷卡、本期應得 / 還可拿回饋、待辦提醒（待登錄、即將結束、點數到期…）。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `today` | date | 伺服器時區的今天 |
| `month` | object |  |
| `rewards` | object |  |
| `events` | object |  |
| `points` | object |  |
| `perks` | object |  |
| `attention` | object[] |  |
| `ongoingEvents` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "today": "2026-11-15",
  "month": {
    "key": "2026-11",
    "spend": 18320,
    "txnCount": 27,
    "lastMonthSpend": 25110
  },
  "rewards": {
    "estimatedThisCycle": 612,
    "estimatedPointsThisCycle": 120,
    "remainingThisCycle": 388,
    "receivedThisMonth": 280,
    "receivedThisYear": 4120
  },
  "events": {
    "ongoing": 8,
    "upcoming": 1,
    "capReached": 2,
    "needsRegistration": 1
  },
  "points": {
    "count": 3,
    "totalValue": 2150,
    "valuedCount": 2,
    "monthEarned": 160,
    "monthSpent": 0,
    "items": [
      {
        "id": 4,
        "name": "全聯福利點",
        "issuer": "全聯",
        "imageUrl": null,
        "color": "hsl(20,70%,55%)",
        "currentBalance": 1350,
        "valuePerPoint": 1,
        "value": 1350,
        "monthEarned": 120,
        "monthSpent": 0,
        "nextExpiry": {
          "amount": 215,
          "remaining": 135,
          "expiryDate": "2026-11-20",
          "daysLeft": 5
        }
      }
    ]
  },
  "perks": {
    "count": 42,
    "pending": 1,
    "nextOpening": {
      "openAt": "2026-12-01T02:30:00.000Z",
      "count": 1,
      "titles": [
        "星巴克大杯指定飲品半價"
      ]
    },
    "offerCount": 0,
    "tierSuggestionCount": 0
  },
  "attention": [
    {
      "type": "registration_needed",
      "severity": "high",
      "eventId": 14,
      "title": "台新 GoGo 雙11",
      "daysLeft": 16,
      "phase": "active"
    },
    {
      "type": "event_ending",
      "severity": "high",
      "eventId": 9,
      "title": "永豐 DAWHO 加碼",
      "daysLeft": 2,
      "remainingReward": 120,
      "remainingCapAmount": 2400
    },
    {
      "type": "point_expiring",
      "severity": "high",
      "pointId": 4,
      "expiryId": 9,
      "title": "全聯福利點",
      "amount": 215,
      "remaining": 135,
      "expiryDate": "2026-11-20",
      "daysLeft": 5
    }
  ],
  "ongoingEvents": []
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/summary' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/cheatsheet` — 常去的店刷哪張

**認證**：API 金鑰

從近 180 天的交易找出刷過兩次以上的店，以常刷金額計算現在的最佳刷法。card / paymentMethod 為名稱。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `days` | integer | 往回看幾天 |
| `merchants` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "days": 180,
  "merchants": [
    {
      "merchant": "全聯",
      "count": 14,
      "totalAmount": 9800,
      "typicalAmount": 680,
      "usual": {
        "cardId": 1,
        "card": "玉山 Pi 卡",
        "paymentMethodId": null,
        "paymentMethod": null,
        "value": 0
      },
      "best": {
        "cardId": 1,
        "card": "玉山 Pi 卡",
        "paymentMethodId": 3,
        "paymentMethod": "LINE Pay",
        "value": 34,
        "effectiveRate": 5,
        "titles": [
          "玉山 Pi 卡 LINE Pay 5%"
        ],
        "needsRegistration": false
      },
      "alreadyBest": false
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/cheatsheet' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/card-review` — 卡片健檢

**認證**：API 金鑰

近 12 個月每張卡的消費、回饋、權益價值、年費進度、帳單與淨賺。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `from` | date | 統計起日 |
| `to` | date | 統計迄日 |
| `totals` | object |  |
| `cards` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "from": "2025-11-16",
  "to": "2026-11-15",
  "totals": {
    "spend": 120000,
    "rewards": 3600,
    "perkValue": 2000,
    "fees": 0,
    "net": 5600
  },
  "cards": [
    {
      "card": {
        "id": 1,
        "name": "玉山 Pi 卡",
        "issuer": "玉山銀行",
        "color": "hsl(210,70%,55%)",
        "imageUrl": null,
        "network": "jcb",
        "tierLabel": "JCB 晶緻卡",
        "lastFour": "1234"
      },
      "spend": 120000,
      "transactionCount": 88,
      "lastUsedAt": "2026-11-15T05:05:00.000Z",
      "rewards": 3600,
      "rewardRate": 3,
      "topEvents": [
        {
          "title": "玉山 Pi 卡 LINE Pay 5%",
          "value": 3000
        }
      ],
      "perkCount": 2,
      "perkUses": 2,
      "perkValue": 2000,
      "perksWithoutValue": 0,
      "billing": {
        "nextClose": "2026-12-05",
        "daysToClose": 20,
        "due": "2026-11-20",
        "daysToDue": 5,
        "closed": true,
        "amount": 9800,
        "openAmount": 4200
      },
      "fee": {
        "fee": 3000,
        "state": "met",
        "payable": 0,
        "periodStart": "2026-03-01",
        "periodEnd": "2027-02-28",
        "chargeMonth": "2027-03",
        "daysLeft": 105,
        "needAmount": 60000,
        "needCount": 12,
        "spent": 84000,
        "count": 61,
        "remainingAmount": 0,
        "remainingCount": 0,
        "note": null
      },
      "net": 5600,
      "advice": "good"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/card-review' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/events` — 回饋活動列表（含本期使用量）

**認證**：API 金鑰

與 App 回饋頁相同的篩選條件。merchantKeywords / excludeMerchantKeywords 在此以字串陣列回傳。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `status` | query | string | active=未結束（含即將開始，預設）、ongoing=進行中、upcoming=即將開始、expired=已結束、all=全部（active / ongoing / upcoming / expired / all） |
| `q` | query | string | 關鍵字（標題、說明、備註、商家關鍵字、卡片 / 支付方式名稱，不分大小寫與空白） |
| `cardId` | query | integer | 只列綁定此卡的活動 |
| `paymentMethodId` | query | string | 只列綁定此支付方式的活動；none=適用直接刷卡的活動 |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `events` | Event[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "events": [
    {
      "id": 12,
      "userId": 1,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "description": null,
      "note": "需登錄，名額 10 萬名",
      "startDate": "2026-10-01",
      "endDate": "2026-12-31",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "minimumSpend": "200.00",
      "minimumSpendScope": "perTransaction",
      "cycleType": "monthly",
      "cycleAnchorDay": 1,
      "matchUnspecifiedPayment": false,
      "requireMerchantMatch": false,
      "merchantKeywords": [],
      "excludeMerchantMatch": true,
      "excludeMerchantKeywords": [
        "繳費",
        "儲值"
      ],
      "rewardRounding": "round",
      "rewardCalcMode": "aggregate",
      "rewardPrecision": 0,
      "requiresRegistration": true,
      "registeredAt": "2026-10-02",
      "sourceUrl": "https://example.com/promo",
      "cards": [
        {
          "id": 1,
          "name": "玉山 Pi 卡",
          "imageUrl": null,
          "color": "hsl(210,70%,55%)",
          "network": "jcb"
        }
      ],
      "paymentMethods": [
        {
          "id": 3,
          "name": "LINE Pay",
          "imageUrl": null
        }
      ],
      "needsRegistration": false,
      "timing": {
        "phase": "active",
        "daysUntilStart": 0,
        "daysLeft": 46,
        "progress": 49.5,
        "cycle": {
          "start": "2026-11-01",
          "end": "2026-11-30",
          "resetDate": "2026-12-01",
          "length": 30,
          "daysLeft": 16,
          "progress": 46.7,
          "endsWithEvent": false
        }
      },
      "usage": {
        "cycleStart": "2026-10-31T16:00:00.000Z",
        "cycleEnd": "2026-11-30T16:00:00.000Z",
        "rewardKind": "percent",
        "usedAmount": 5000,
        "txnCount": 3,
        "excludedCount": 1,
        "qualifyingCount": null,
        "estimatedReward": 250,
        "potentialReward": 250,
        "cap": 300,
        "capReached": false,
        "capUsedPercent": 83.33,
        "remainingReward": 50,
        "remainingCapAmount": 990,
        "remainingCapTransactions": null,
        "minimumSpend": 200,
        "minimumSpendScope": "perTransaction",
        "thresholdMet": true,
        "remainingToThreshold": 0,
        "effectiveRate": 5,
        "rewardRounding": "round",
        "rewardCalcMode": "aggregate",
        "rewardPrecision": 0,
        "txnRewards": null
      },
      "createdAt": "2026-10-01T02:00:00.000Z",
      "updatedAt": "2026-10-02T02:00:00.000Z"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/events' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/transactions` — 交易紀錄

**認證**：API 金鑰

分頁列出交易（預設每頁 50，最多 500）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `q` | query | string | 關鍵字（比對備註、卡片名稱、支付方式名稱） |
| `cardId` | query | integer | 卡片 ID |
| `paymentMethodId` | query | string | 支付方式 ID；none=未使用電子支付 |
| `from` | query | datetime | 交易時間起（ISO 8601，含） |
| `to` | query | datetime | 交易時間迄（ISO 8601，含） |
| `minAmount` | query | number | 金額下限 |
| `maxAmount` | query | number | 金額上限 |
| `source` | query | string | 來源（api / manual） |
| `page` | query | integer | 頁碼 |
| `pageSize` | query | integer | 每頁筆數（最多 500） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `items` | Transaction[] |  |
| `total` | integer | 總筆數 |
| `page` | integer | 頁碼 |
| `pageSize` | integer | 每頁筆數 |

```json
{
  "items": [
    {
      "id": 501,
      "cardId": 1,
      "card": {
        "id": 1,
        "name": "玉山 Pi 卡",
        "imageUrl": null,
        "network": "jcb",
        "color": "hsl(210,70%,55%)",
        "lastFour": "1234"
      },
      "paymentMethodId": 3,
      "paymentMethod": {
        "id": 3,
        "name": "LINE Pay",
        "imageUrl": null
      },
      "amount": "1280.00",
      "transactionAt": "2026-11-15T05:05:00.000Z",
      "note": "全聯 信義店",
      "latitude": 25.033,
      "longitude": 121.5654,
      "externalRef": "ledger-8831",
      "source": "api",
      "rawCardName": "玉山 Pi 卡",
      "rawPaymentMethodName": "LINE Pay",
      "matchedEvents": [
        {
          "id": 12,
          "title": "玉山 Pi 卡 LINE Pay 5%",
          "cashbackPercent": "5.000",
          "cashbackFixed": null,
          "rewardType": "cash",
          "maxReward": "300.00",
          "estimatedReward": 64,
          "matchedKeyword": null
        }
      ],
      "createdAt": "2026-11-15T05:05:01.000Z",
      "updatedAt": "2026-11-15T05:05:01.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 50
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/transactions' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

### `GET /api/external/points` — 點數餘額與到期

**認證**：API 金鑰

各點數餘額、換算價值、尚未到期的到期提醒，以及依效期規則估算的到期批次。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `points` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "points": [
    {
      "id": 4,
      "name": "全聯福利點",
      "issuer": "全聯",
      "currentBalance": 1350,
      "valuePerPoint": 1,
      "value": 1350,
      "imageUrl": null,
      "expiryRuleText": "獲得的隔年 12/31 到期",
      "estimatedExpiries": [
        {
          "amount": 1215,
          "expiryDate": "2027-12-31"
        }
      ],
      "expiries": [
        {
          "amount": 215,
          "usedAmount": 80,
          "remaining": 135,
          "expiryDate": "2026-12-31",
          "note": null
        }
      ]
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X GET 'https://你的網域/api/external/points' \
  -H 'Authorization: Bearer mcb_你的金鑰'
```

## 外部串接：Claude

讓 Claude 以自訂連接器（MCP）連進來，使用 API 金鑰認證。

### `POST /mcp` — MCP 端點（Claude 自訂連接器）

**認證**：API 金鑰

讓 Claude 直接查詢與更新這裡的資料。採 MCP Streamable HTTP，無 session，每個請求回一份 JSON。

**設定**：Claude「自訂 → 連接器」新增自訂連接器，網址填 `https://你的網域/mcp`，在 Request headers 加上 `X-API-Key`，值為 API 金鑰。金鑰不能放在網址。

**金鑰權限決定有哪些工具**：`lists` 只有 list_cards_and_payments；`read` 再加 recommend_card、best_cards_for_usual_shops、get_overview、list_perks、list_campaigns、list_transactions、review_cards、list_points；`full` 再加 add_transaction、save_perks、record_perk_result、update_points。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `jsonrpc` * | string | 固定 2.0 |
| `id` | integer | 請求編號；通知不帶 |
| `method` * | string | initialize、ping、tools/list、tools/call |
| `params` | object | 依 method 而定 |

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "recommend_card",
    "arguments": {
      "amount": 1000,
      "merchant": "全聯"
    }
  }
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `jsonrpc` | string | 2.0 |
| `id` | integer | 請求編號 |
| `result` | object | 結果 |

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"amount\":1000,\"options\":[…]}"
      }
    ],
    "isError": false
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 沒有帶 API 金鑰 |
| 401 | `INVALID_API_KEY` | 金鑰錯誤或已停用 |
| 403 | `INSUFFICIENT_SCOPE` | 這把金鑰的權限不包含此操作 |
| 429 | `RATE_LIMITED` | 超過每分鐘請求上限（預設 300 次，見 Retry-After） |

**範例**

```bash
curl -X POST 'https://你的網域/mcp' \
  -H 'Authorization: Bearer mcb_你的金鑰' \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"recommend_card","arguments":{"amount":1000,"merchant":"全聯"}}}'
```

## 首頁

App 首頁總覽（Session）。

### `GET /api/dashboard/summary` — 首頁總覽

**認證**：登入 Session

App 首頁一次取得所有統計與提醒（取代逐一抓取各點數歷史）。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `today` | date | 伺服器時區的今天 |
| `month` | object |  |
| `rewards` | object |  |
| `events` | object |  |
| `points` | object |  |
| `perks` | object |  |
| `attention` | object[] |  |
| `ongoingEvents` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "today": "2026-11-15",
  "month": {
    "key": "2026-11",
    "spend": 18320,
    "txnCount": 27,
    "lastMonthSpend": 25110
  },
  "rewards": {
    "estimatedThisCycle": 612,
    "estimatedPointsThisCycle": 120,
    "remainingThisCycle": 388,
    "receivedThisMonth": 280,
    "receivedThisYear": 4120
  },
  "events": {
    "ongoing": 8,
    "upcoming": 1,
    "capReached": 2,
    "needsRegistration": 1
  },
  "points": {
    "count": 3,
    "totalValue": 2150,
    "valuedCount": 2,
    "monthEarned": 160,
    "monthSpent": 0,
    "items": [
      {
        "id": 4,
        "name": "全聯福利點",
        "issuer": "全聯",
        "imageUrl": null,
        "color": "hsl(20,70%,55%)",
        "currentBalance": 1350,
        "valuePerPoint": 1,
        "value": 1350,
        "monthEarned": 120,
        "monthSpent": 0,
        "nextExpiry": {
          "amount": 215,
          "remaining": 135,
          "expiryDate": "2026-11-20",
          "daysLeft": 5
        }
      }
    ]
  },
  "perks": {
    "count": 42,
    "pending": 1,
    "nextOpening": {
      "openAt": "2026-12-01T02:30:00.000Z",
      "count": 1,
      "titles": [
        "星巴克大杯指定飲品半價"
      ]
    },
    "offerCount": 0,
    "tierSuggestionCount": 0
  },
  "attention": [
    {
      "type": "registration_needed",
      "severity": "high",
      "eventId": 14,
      "title": "台新 GoGo 雙11",
      "daysLeft": 16,
      "phase": "active"
    },
    {
      "type": "event_ending",
      "severity": "high",
      "eventId": 9,
      "title": "永豐 DAWHO 加碼",
      "daysLeft": 2,
      "remainingReward": 120,
      "remainingCapAmount": 2400
    },
    {
      "type": "point_expiring",
      "severity": "high",
      "pointId": 4,
      "expiryId": 9,
      "title": "全聯福利點",
      "amount": 215,
      "remaining": 135,
      "expiryDate": "2026-11-20",
      "daysLeft": 5
    }
  ],
  "ongoingEvents": []
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/dashboard/summary' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 回饋活動

活動的新增、修改、複製、登錄與刷卡建議（Session）。

### `GET /api/cashback` — 列出回饋活動

**認證**：登入 Session

每筆附 timing（剩餘天數、本期區間）與 usage（本期已刷、應得回饋、距上限）。預設依結束日排序（沒有結束日的排最後）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `status` | query | string | active=未結束（含即將開始，預設）、ongoing=進行中、upcoming=即將開始、expired=已結束、all=全部（active / ongoing / upcoming / expired / all） |
| `q` | query | string | 關鍵字（標題、說明、備註、商家關鍵字、卡片 / 支付方式名稱，不分大小寫與空白） |
| `cardId` | query | integer | 只列綁定此卡的活動 |
| `paymentMethodId` | query | string | 只列綁定此支付方式的活動；none=適用直接刷卡的活動 |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |
| `id` | integer | 活動 ID |
| `userId` | integer | 擁有者 |
| `cards` | CardRef[] |  |
| `paymentMethods` | PaymentMethodRef[] |  |
| `point` | object \| null |  |
| `needsRegistration` | boolean | 需要登錄但尚未登錄 |
| `timing` | Timing | 伺服器計算的時間資訊，前端直接顯示即可 |
| `usage` | Usage | 依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
[
  {
    "id": 12,
    "userId": 1,
    "title": "玉山 Pi 卡 LINE Pay 5%",
    "description": null,
    "note": "需登錄，名額 10 萬名",
    "startDate": "2026-10-01",
    "endDate": "2026-12-31",
    "cashbackPercent": "5.000",
    "cashbackFixed": null,
    "rewardType": "cash",
    "maxReward": "300.00",
    "minimumSpend": "200.00",
    "minimumSpendScope": "perTransaction",
    "cycleType": "monthly",
    "cycleAnchorDay": 1,
    "matchUnspecifiedPayment": false,
    "requireMerchantMatch": false,
    "merchantKeywords": null,
    "excludeMerchantMatch": true,
    "excludeMerchantKeywords": "繳費\n儲值",
    "rewardRounding": "round",
    "rewardCalcMode": "aggregate",
    "rewardPrecision": 0,
    "requiresRegistration": true,
    "registeredAt": "2026-10-02",
    "sourceUrl": "https://example.com/promo",
    "cards": [
      {
        "id": 1,
        "name": "玉山 Pi 卡",
        "imageUrl": null,
        "color": "hsl(210,70%,55%)",
        "network": "jcb"
      }
    ],
    "paymentMethods": [
      {
        "id": 3,
        "name": "LINE Pay",
        "imageUrl": null
      }
    ],
    "needsRegistration": false,
    "timing": {
      "phase": "active",
      "daysUntilStart": 0,
      "daysLeft": 46,
      "progress": 49.5,
      "cycle": {
        "start": "2026-11-01",
        "end": "2026-11-30",
        "resetDate": "2026-12-01",
        "length": 30,
        "daysLeft": 16,
        "progress": 46.7,
        "endsWithEvent": false
      }
    },
    "usage": {
      "cycleStart": "2026-10-31T16:00:00.000Z",
      "cycleEnd": "2026-11-30T16:00:00.000Z",
      "rewardKind": "percent",
      "usedAmount": 5000,
      "txnCount": 3,
      "excludedCount": 1,
      "qualifyingCount": null,
      "estimatedReward": 250,
      "potentialReward": 250,
      "cap": 300,
      "capReached": false,
      "capUsedPercent": 83.33,
      "remainingReward": 50,
      "remainingCapAmount": 990,
      "remainingCapTransactions": null,
      "minimumSpend": 200,
      "minimumSpendScope": "perTransaction",
      "thresholdMet": true,
      "remainingToThreshold": 0,
      "effectiveRate": 5,
      "rewardRounding": "round",
      "rewardCalcMode": "aggregate",
      "rewardPrecision": 0,
      "txnRewards": null
    },
    "createdAt": "2026-10-01T02:00:00.000Z",
    "updatedAt": "2026-10-02T02:00:00.000Z"
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/cashback` — 新增回饋活動

**認證**：登入 Session

只有 title 必填，其餘欄位見 EventInput。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` * | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |

```json
{
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": 5,
  "maxReward": 300,
  "minimumSpend": 200,
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "cardIds": [
    1
  ],
  "paymentMethodIds": [
    3
  ],
  "requiresRegistration": true,
  "excludeMerchantMatch": true,
  "excludeMerchantKeywords": "繳費\n儲值"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |
| `id` | integer | 活動 ID |
| `userId` | integer | 擁有者 |
| `cards` | CardRef[] |  |
| `paymentMethods` | PaymentMethodRef[] |  |
| `point` | object \| null |  |
| `needsRegistration` | boolean | 需要登錄但尚未登錄 |
| `timing` | Timing | 伺服器計算的時間資訊，前端直接顯示即可 |
| `usage` | Usage | 依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 12,
  "userId": 1,
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "description": null,
  "note": "需登錄，名額 10 萬名",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": "5.000",
  "cashbackFixed": null,
  "rewardType": "cash",
  "maxReward": "300.00",
  "minimumSpend": "200.00",
  "minimumSpendScope": "perTransaction",
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "matchUnspecifiedPayment": false,
  "requireMerchantMatch": false,
  "merchantKeywords": null,
  "excludeMerchantMatch": true,
  "excludeMerchantKeywords": "繳費\n儲值",
  "rewardRounding": "round",
  "rewardCalcMode": "aggregate",
  "rewardPrecision": 0,
  "requiresRegistration": true,
  "registeredAt": "2026-10-02",
  "sourceUrl": "https://example.com/promo",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "imageUrl": null,
      "color": "hsl(210,70%,55%)",
      "network": "jcb"
    }
  ],
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "imageUrl": null
    }
  ],
  "needsRegistration": false,
  "timing": {
    "phase": "active",
    "daysUntilStart": 0,
    "daysLeft": 46,
    "progress": 49.5,
    "cycle": {
      "start": "2026-11-01",
      "end": "2026-11-30",
      "resetDate": "2026-12-01",
      "length": 30,
      "daysLeft": 16,
      "progress": 46.7,
      "endsWithEvent": false
    }
  },
  "usage": {
    "cycleStart": "2026-10-31T16:00:00.000Z",
    "cycleEnd": "2026-11-30T16:00:00.000Z",
    "rewardKind": "percent",
    "usedAmount": 5000,
    "txnCount": 3,
    "excludedCount": 1,
    "qualifyingCount": null,
    "estimatedReward": 250,
    "potentialReward": 250,
    "cap": 300,
    "capReached": false,
    "capUsedPercent": 83.33,
    "remainingReward": 50,
    "remainingCapAmount": 990,
    "remainingCapTransactions": null,
    "minimumSpend": 200,
    "minimumSpendScope": "perTransaction",
    "thresholdMet": true,
    "remainingToThreshold": 0,
    "effectiveRate": 5,
    "rewardRounding": "round",
    "rewardCalcMode": "aggregate",
    "rewardPrecision": 0,
    "txnRewards": null
  },
  "createdAt": "2026-10-01T02:00:00.000Z",
  "updatedAt": "2026-10-02T02:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TITLE_REQUIRED` | 沒有活動名稱 |
| 400 | `DATE_RANGE_INVALID` | 結束日早於開始日 |
| 400 | `INVALID_CASHBACK_PERCENT` | 回饋 % 不在 0-100 |
| 400 | `INVALID_START_DATE` | 日期格式錯誤 |
| 400 | `INVALID_CYCLE_ANCHOR_DAY` | 重置日超出範圍 |
| 400 | `INVALID_SOURCE_URL` | 網址不是 http/https |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/cashback' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"title":"玉山 Pi 卡 LINE Pay 5%","startDate":"2026-10-01","endDate":"2026-12-31","cashbackPercent":5,"maxReward":300,"minimumSpend":200,"cycleType":"monthly","cycleAnchorDay":1,"cardIds":[1],"paymentMethodIds":[3],"requiresRegistration":true,"excludeMerchantMatch":true,"excludeMerchantKeywords":"繳費\n儲值"}'
```

### `GET /api/cashback/{id}` — 取得單一活動

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |
| `id` | integer | 活動 ID |
| `userId` | integer | 擁有者 |
| `cards` | CardRef[] |  |
| `paymentMethods` | PaymentMethodRef[] |  |
| `point` | object \| null |  |
| `needsRegistration` | boolean | 需要登錄但尚未登錄 |
| `timing` | Timing | 伺服器計算的時間資訊，前端直接顯示即可 |
| `usage` | Usage | 依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 12,
  "userId": 1,
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "description": null,
  "note": "需登錄，名額 10 萬名",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": "5.000",
  "cashbackFixed": null,
  "rewardType": "cash",
  "maxReward": "300.00",
  "minimumSpend": "200.00",
  "minimumSpendScope": "perTransaction",
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "matchUnspecifiedPayment": false,
  "requireMerchantMatch": false,
  "merchantKeywords": null,
  "excludeMerchantMatch": true,
  "excludeMerchantKeywords": "繳費\n儲值",
  "rewardRounding": "round",
  "rewardCalcMode": "aggregate",
  "rewardPrecision": 0,
  "requiresRegistration": true,
  "registeredAt": "2026-10-02",
  "sourceUrl": "https://example.com/promo",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "imageUrl": null,
      "color": "hsl(210,70%,55%)",
      "network": "jcb"
    }
  ],
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "imageUrl": null
    }
  ],
  "needsRegistration": false,
  "timing": {
    "phase": "active",
    "daysUntilStart": 0,
    "daysLeft": 46,
    "progress": 49.5,
    "cycle": {
      "start": "2026-11-01",
      "end": "2026-11-30",
      "resetDate": "2026-12-01",
      "length": 30,
      "daysLeft": 16,
      "progress": 46.7,
      "endsWithEvent": false
    }
  },
  "usage": {
    "cycleStart": "2026-10-31T16:00:00.000Z",
    "cycleEnd": "2026-11-30T16:00:00.000Z",
    "rewardKind": "percent",
    "usedAmount": 5000,
    "txnCount": 3,
    "excludedCount": 1,
    "qualifyingCount": null,
    "estimatedReward": 250,
    "potentialReward": 250,
    "cap": 300,
    "capReached": false,
    "capUsedPercent": 83.33,
    "remainingReward": 50,
    "remainingCapAmount": 990,
    "remainingCapTransactions": null,
    "minimumSpend": 200,
    "minimumSpendScope": "perTransaction",
    "thresholdMet": true,
    "remainingToThreshold": 0,
    "effectiveRate": 5,
    "rewardRounding": "round",
    "rewardCalcMode": "aggregate",
    "rewardPrecision": 0,
    "txnRewards": null
  },
  "createdAt": "2026-10-01T02:00:00.000Z",
  "updatedAt": "2026-10-02T02:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `PUT /api/cashback/{id}` — 更新活動（部分更新）

**認證**：登入 Session

只更新 body 有帶的欄位；cardIds / paymentMethodIds 有帶時整組取代。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` * | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |

```json
{
  "maxReward": 500,
  "endDate": "2027-01-31"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |
| `id` | integer | 活動 ID |
| `userId` | integer | 擁有者 |
| `cards` | CardRef[] |  |
| `paymentMethods` | PaymentMethodRef[] |  |
| `point` | object \| null |  |
| `needsRegistration` | boolean | 需要登錄但尚未登錄 |
| `timing` | Timing | 伺服器計算的時間資訊，前端直接顯示即可 |
| `usage` | Usage | 依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 12,
  "userId": 1,
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "description": null,
  "note": "需登錄，名額 10 萬名",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": "5.000",
  "cashbackFixed": null,
  "rewardType": "cash",
  "maxReward": "300.00",
  "minimumSpend": "200.00",
  "minimumSpendScope": "perTransaction",
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "matchUnspecifiedPayment": false,
  "requireMerchantMatch": false,
  "merchantKeywords": null,
  "excludeMerchantMatch": true,
  "excludeMerchantKeywords": "繳費\n儲值",
  "rewardRounding": "round",
  "rewardCalcMode": "aggregate",
  "rewardPrecision": 0,
  "requiresRegistration": true,
  "registeredAt": "2026-10-02",
  "sourceUrl": "https://example.com/promo",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "imageUrl": null,
      "color": "hsl(210,70%,55%)",
      "network": "jcb"
    }
  ],
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "imageUrl": null
    }
  ],
  "needsRegistration": false,
  "timing": {
    "phase": "active",
    "daysUntilStart": 0,
    "daysLeft": 46,
    "progress": 49.5,
    "cycle": {
      "start": "2026-11-01",
      "end": "2026-11-30",
      "resetDate": "2026-12-01",
      "length": 30,
      "daysLeft": 16,
      "progress": 46.7,
      "endsWithEvent": false
    }
  },
  "usage": {
    "cycleStart": "2026-10-31T16:00:00.000Z",
    "cycleEnd": "2026-11-30T16:00:00.000Z",
    "rewardKind": "percent",
    "usedAmount": 5000,
    "txnCount": 3,
    "excludedCount": 1,
    "qualifyingCount": null,
    "estimatedReward": 250,
    "potentialReward": 250,
    "cap": 300,
    "capReached": false,
    "capUsedPercent": 83.33,
    "remainingReward": 50,
    "remainingCapAmount": 990,
    "remainingCapTransactions": null,
    "minimumSpend": 200,
    "minimumSpendScope": "perTransaction",
    "thresholdMet": true,
    "remainingToThreshold": 0,
    "effectiveRate": 5,
    "rewardRounding": "round",
    "rewardCalcMode": "aggregate",
    "rewardPrecision": 0,
    "txnRewards": null
  },
  "createdAt": "2026-10-01T02:00:00.000Z",
  "updatedAt": "2026-10-02T02:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TITLE_REQUIRED` | 沒有活動名稱 |
| 400 | `DATE_RANGE_INVALID` | 結束日早於開始日 |
| 400 | `INVALID_CASHBACK_PERCENT` | 回饋 % 不在 0-100 |
| 400 | `INVALID_START_DATE` | 日期格式錯誤 |
| 400 | `INVALID_CYCLE_ANCHOR_DAY` | 重置日超出範圍 |
| 400 | `INVALID_SOURCE_URL` | 網址不是 http/https |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/cashback/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"maxReward":500,"endDate":"2027-01-31"}'
```

### `DELETE /api/cashback/{id}` — 刪除活動

**認證**：登入 Session

同時刪除此活動的入帳紀錄；交易紀錄不受影響。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/cashback/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/cashback/{id}/duplicate` — 複製活動

**認證**：登入 Session

常用於銀行換季重新公告的活動：複製所有條件與綁定，可順便指定新的名稱與期間；登錄狀態會清空。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 新名稱（預設「原名稱（複製）」） |
| `startDate` | date \| null | 新開始日 |
| `endDate` | date \| null | 新結束日 |

```json
{
  "startDate": "2027-01-01",
  "endDate": "2027-03-31"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |
| `id` | integer | 活動 ID |
| `userId` | integer | 擁有者 |
| `cards` | CardRef[] |  |
| `paymentMethods` | PaymentMethodRef[] |  |
| `point` | object \| null |  |
| `needsRegistration` | boolean | 需要登錄但尚未登錄 |
| `timing` | Timing | 伺服器計算的時間資訊，前端直接顯示即可 |
| `usage` | Usage | 依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 12,
  "userId": 1,
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "description": null,
  "note": "需登錄，名額 10 萬名",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": "5.000",
  "cashbackFixed": null,
  "rewardType": "cash",
  "maxReward": "300.00",
  "minimumSpend": "200.00",
  "minimumSpendScope": "perTransaction",
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "matchUnspecifiedPayment": false,
  "requireMerchantMatch": false,
  "merchantKeywords": null,
  "excludeMerchantMatch": true,
  "excludeMerchantKeywords": "繳費\n儲值",
  "rewardRounding": "round",
  "rewardCalcMode": "aggregate",
  "rewardPrecision": 0,
  "requiresRegistration": true,
  "registeredAt": "2026-10-02",
  "sourceUrl": "https://example.com/promo",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "imageUrl": null,
      "color": "hsl(210,70%,55%)",
      "network": "jcb"
    }
  ],
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "imageUrl": null
    }
  ],
  "needsRegistration": false,
  "timing": {
    "phase": "active",
    "daysUntilStart": 0,
    "daysLeft": 46,
    "progress": 49.5,
    "cycle": {
      "start": "2026-11-01",
      "end": "2026-11-30",
      "resetDate": "2026-12-01",
      "length": 30,
      "daysLeft": 16,
      "progress": 46.7,
      "endsWithEvent": false
    }
  },
  "usage": {
    "cycleStart": "2026-10-31T16:00:00.000Z",
    "cycleEnd": "2026-11-30T16:00:00.000Z",
    "rewardKind": "percent",
    "usedAmount": 5000,
    "txnCount": 3,
    "excludedCount": 1,
    "qualifyingCount": null,
    "estimatedReward": 250,
    "potentialReward": 250,
    "cap": 300,
    "capReached": false,
    "capUsedPercent": 83.33,
    "remainingReward": 50,
    "remainingCapAmount": 990,
    "remainingCapTransactions": null,
    "minimumSpend": 200,
    "minimumSpendScope": "perTransaction",
    "thresholdMet": true,
    "remainingToThreshold": 0,
    "effectiveRate": 5,
    "rewardRounding": "round",
    "rewardCalcMode": "aggregate",
    "rewardPrecision": 0,
    "txnRewards": null
  },
  "createdAt": "2026-10-01T02:00:00.000Z",
  "updatedAt": "2026-10-02T02:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |

**範例**

```bash
curl -X POST 'https://你的網域/api/cashback/1/duplicate' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"startDate":"2027-01-01","endDate":"2027-03-31"}'
```

### `PUT /api/cashback/{id}/registration` — 標記已登錄 / 取消登錄

**認證**：登入 Session

會自動把活動設為「需要登錄」。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `registered` * | boolean | true=已登錄 |
| `date` | date \| null | 登錄日（預設今天） |

```json
{
  "registered": true
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 活動名稱（必填） |
| `description` | string \| null | 活動原文 / 說明 |
| `note` | string \| null | 備註 / 注意事項 |
| `startDate` | date \| null | 開始日（含） |
| `endDate` | date \| null | 結束日（含） |
| `cashbackPercent` | number \| null | 回饋 %（0-100，可到小數點後三位） |
| `cashbackFixed` | number \| null | 固定回饋金額 / 點數（與 % 二擇一，% 優先） |
| `rewardType` | string | 回饋類型（cash / point / coupon / other） |
| `pointId` | integer \| null | rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較 |
| `maxReward` | number \| null | 每週期回饋上限 |
| `minimumSpend` | number \| null | 門檻金額 |
| `minimumSpendScope` | string | perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋（perTransaction / cycleTotal） |
| `cycleType` | string | 重置週期（none / weekly / biweekly / monthly） |
| `cycleAnchorDay` | integer \| null | weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底） |
| `cardIds` | integer[] |  |
| `paymentMethodIds` | integer[] |  |
| `matchUnspecifiedPayment` | boolean | 有指定支付方式時，未使用電子支付的交易也一併計入 |
| `requireMerchantMatch` | boolean | 商家限定：交易文字需包含 merchantKeywords 其一 |
| `merchantKeywords` | string \| null | 限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白） |
| `excludeMerchantMatch` | boolean | 排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件） |
| `excludeMerchantKeywords` | string \| null | 排除商家關鍵字 |
| `rewardRounding` | string | 捨入方式（round / floor） |
| `rewardCalcMode` | string | aggregate=週期內加總後計算；perTransaction=逐筆計算後加總（aggregate / perTransaction） |
| `rewardPrecision` | integer | 捨入到小數點後幾位（0-6） |
| `requiresRegistration` | boolean | 活動需要登錄 |
| `registeredAt` | date \| null | 完成登錄的日期（null=尚未登錄） |
| `sourceUrl` | string \| null | 活動網址（僅接受 http/https） |
| `id` | integer | 活動 ID |
| `userId` | integer | 擁有者 |
| `cards` | CardRef[] |  |
| `paymentMethods` | PaymentMethodRef[] |  |
| `point` | object \| null |  |
| `needsRegistration` | boolean | 需要登錄但尚未登錄 |
| `timing` | Timing | 伺服器計算的時間資訊，前端直接顯示即可 |
| `usage` | Usage | 依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 12,
  "userId": 1,
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "description": null,
  "note": "需登錄，名額 10 萬名",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": "5.000",
  "cashbackFixed": null,
  "rewardType": "cash",
  "maxReward": "300.00",
  "minimumSpend": "200.00",
  "minimumSpendScope": "perTransaction",
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "matchUnspecifiedPayment": false,
  "requireMerchantMatch": false,
  "merchantKeywords": null,
  "excludeMerchantMatch": true,
  "excludeMerchantKeywords": "繳費\n儲值",
  "rewardRounding": "round",
  "rewardCalcMode": "aggregate",
  "rewardPrecision": 0,
  "requiresRegistration": true,
  "registeredAt": "2026-10-02",
  "sourceUrl": "https://example.com/promo",
  "cards": [
    {
      "id": 1,
      "name": "玉山 Pi 卡",
      "imageUrl": null,
      "color": "hsl(210,70%,55%)",
      "network": "jcb"
    }
  ],
  "paymentMethods": [
    {
      "id": 3,
      "name": "LINE Pay",
      "imageUrl": null
    }
  ],
  "needsRegistration": false,
  "timing": {
    "phase": "active",
    "daysUntilStart": 0,
    "daysLeft": 46,
    "progress": 49.5,
    "cycle": {
      "start": "2026-11-01",
      "end": "2026-11-30",
      "resetDate": "2026-12-01",
      "length": 30,
      "daysLeft": 16,
      "progress": 46.7,
      "endsWithEvent": false
    }
  },
  "usage": {
    "cycleStart": "2026-10-31T16:00:00.000Z",
    "cycleEnd": "2026-11-30T16:00:00.000Z",
    "rewardKind": "percent",
    "usedAmount": 5000,
    "txnCount": 3,
    "excludedCount": 1,
    "qualifyingCount": null,
    "estimatedReward": 250,
    "potentialReward": 250,
    "cap": 300,
    "capReached": false,
    "capUsedPercent": 83.33,
    "remainingReward": 50,
    "remainingCapAmount": 990,
    "remainingCapTransactions": null,
    "minimumSpend": 200,
    "minimumSpendScope": "perTransaction",
    "thresholdMet": true,
    "remainingToThreshold": 0,
    "effectiveRate": 5,
    "rewardRounding": "round",
    "rewardCalcMode": "aggregate",
    "rewardPrecision": 0,
    "txnRewards": null
  },
  "createdAt": "2026-10-01T02:00:00.000Z",
  "updatedAt": "2026-10-02T02:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/cashback/1/registration' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"registered":true}'
```

### `GET /api/cashback/recommend` — 刷哪張最划算

**認證**：登入 Session

同外部 API `/api/external/recommend`（不含 best 欄位），供 App「刷哪張」頁使用。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `amount` * | query | number | 消費金額（必填） |
| `merchant` | query | string | 商家名稱，用來比對商家限定 / 排除商家（例如「全聯」「CAMA」） |
| `cardId` | query | integer | 只考慮這張卡 |
| `paymentMethodId` | query | string | 只考慮這個支付方式；none=直接刷卡 |
| `at` | query | datetime | 以這個時間點計算（ISO 8601，預設現在） |
| `limit` | query | integer | 最多回傳幾個組合（1-50，預設 10） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `amount` | number | 消費金額 |
| `merchant` | string | 商家 |
| `at` | datetime | 以哪個時間點計算 |
| `consideredEvents` | integer | 納入評估的進行中活動數 |
| `options` | object[] |  |
| `split` | object \| null | 拆成幾筆付更划算時（多拿 10 元以上）才有；部分活動不允許拆單 |
| `perks` | object[] |  |

```json
{
  "amount": 1000,
  "merchant": "全聯",
  "at": "2026-11-15T05:00:00.000Z",
  "consideredEvents": 6,
  "options": [
    {
      "cardId": 2,
      "card": {
        "id": 2,
        "name": "國泰 CUBE",
        "imageUrl": null,
        "color": null,
        "network": "visa"
      },
      "paymentMethodId": 3,
      "paymentMethod": {
        "id": 3,
        "name": "LINE Pay",
        "imageUrl": null
      },
      "totalReward": 30,
      "totalValue": 30,
      "effectiveRate": 3,
      "contributions": [
        {
          "eventId": 7,
          "title": "CUBE LINE Pay 3%",
          "rewardType": "point",
          "reward": 30,
          "cashbackPercent": 3,
          "cashbackFixed": null,
          "capBefore": null,
          "capReachedAfter": null,
          "remainingRewardAfter": null,
          "thresholdMetAfter": true,
          "remainingToThresholdAfter": 0,
          "needsRegistration": false,
          "merchantKeyword": null
        }
      ],
      "missed": []
    },
    {
      "cardId": 1,
      "card": {
        "id": 1,
        "name": "玉山 Pi 卡",
        "imageUrl": null,
        "color": null,
        "network": "jcb"
      },
      "paymentMethodId": null,
      "paymentMethod": null,
      "totalReward": 5,
      "totalValue": 5,
      "effectiveRate": 0.5,
      "contributions": [
        {
          "eventId": 12,
          "title": "玉山 5%",
          "rewardType": "cash",
          "reward": 5,
          "cashbackPercent": 5,
          "cashbackFixed": null,
          "capBefore": false,
          "capReachedAfter": true,
          "remainingRewardAfter": 0,
          "thresholdMetAfter": true,
          "remainingToThresholdAfter": 0,
          "needsRegistration": false,
          "merchantKeyword": null
        }
      ],
      "missed": [
        {
          "eventId": 15,
          "title": "全聯不回饋活動",
          "reason": "excludedMerchant",
          "keyword": "全聯",
          "minimumSpend": null
        }
      ]
    }
  ],
  "split": null,
  "perks": []
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `AMOUNT_REQUIRED` | 沒有帶 amount |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback/recommend?amount=1000' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/cashback/cheatsheet` — 常去的店刷哪張

**認證**：登入 Session

同外部 API `/api/external/cheatsheet`，但 card / paymentMethod 為物件。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `days` | integer | 往回看幾天 |
| `merchants` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "days": 180,
  "merchants": [
    {
      "merchant": "全聯",
      "count": 14,
      "totalAmount": 9800,
      "typicalAmount": 680,
      "usual": {
        "cardId": 1,
        "card": {
          "id": 1,
          "name": "玉山 Pi 卡",
          "imageUrl": null,
          "color": null,
          "network": "jcb"
        },
        "paymentMethodId": null,
        "paymentMethod": null,
        "value": 0
      },
      "best": {
        "cardId": 1,
        "card": {
          "id": 1,
          "name": "玉山 Pi 卡",
          "imageUrl": null,
          "color": null,
          "network": "jcb"
        },
        "paymentMethodId": 3,
        "paymentMethod": {
          "id": 3,
          "name": "LINE Pay",
          "imageUrl": null,
          "color": null
        },
        "value": 34,
        "effectiveRate": 5,
        "titles": [
          "玉山 Pi 卡 LINE Pay 5%"
        ],
        "needsRegistration": false
      },
      "alreadyBest": false
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback/cheatsheet' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 回饋核對

應得回饋 vs 實際入帳（Session）。

### `GET /api/cashback/missed` — 漏拿檢討

**認證**：登入 Session

把整個月的交易依時間順序重算，每筆改用當下最佳的刷法，與實際拿到的回饋比較；活動上限不會重複計算。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `month` | query | string | 月份 YYYY-MM（預設本月） |
| `switch` | query | string | card=只換卡片、支付方式不變（預設）；any=支付方式也可以換（card / any） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `month` | string | 月份 |
| `from` | date | 起日 |
| `to` | date | 迄日 |
| `transactionCount` | integer | 交易筆數 |
| `earned` | number | 實際回饋（元） |
| `possible` | number | 每筆都用當下最佳刷法可拿 |
| `missed` | number | 少拿 |
| `items` | object[] |  |

```json
{
  "month": "2026-10",
  "from": "2026-10-01",
  "to": "2026-10-31",
  "transactionCount": 27,
  "earned": 412,
  "possible": 520,
  "missed": 108,
  "items": [
    {
      "transactionId": 498,
      "transactionAt": "2026-10-12T04:10:00.000Z",
      "amount": 680,
      "note": "全聯 信義店",
      "used": {
        "cardId": 1,
        "card": {
          "id": 1,
          "name": "玉山 Pi 卡",
          "imageUrl": null,
          "color": null,
          "network": "jcb"
        },
        "paymentMethodId": null,
        "paymentMethod": null,
        "value": 0
      },
      "better": {
        "cardId": 1,
        "card": {
          "id": 1,
          "name": "玉山 Pi 卡",
          "imageUrl": null,
          "color": null,
          "network": "jcb"
        },
        "paymentMethodId": 3,
        "paymentMethod": {
          "id": 3,
          "name": "LINE Pay",
          "imageUrl": null,
          "color": null
        },
        "value": 34,
        "titles": [
          "玉山 Pi 卡 LINE Pay 5%"
        ],
        "needsRegistration": false
      },
      "missed": 34
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_MONTH` | 月份格式錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback/missed' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/cashback/rewards-audit` — 回饋核對（應得 vs 實際入帳）

**認證**：登入 Session

依交易紀錄計算每個活動在指定區間「應得」的回饋，附上計入 / 排除的交易明細，以及與該區間重疊的入帳紀錄，用來核對銀行有沒有少給。

- range=cycle（預設）：各活動本期
- range=prevCycle：各活動上一個已結束的週期（無週期或尚未滿一期的活動會略過）
- range=range：自訂 from / to（to 不含）

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `status` | query | string | active=未結束（含即將開始，預設）、ongoing=進行中、upcoming=即將開始、expired=已結束、all=全部（active / ongoing / upcoming / expired / all） |
| `q` | query | string | 關鍵字（標題、說明、備註、商家關鍵字、卡片 / 支付方式名稱，不分大小寫與空白） |
| `cardId` | query | integer | 只列綁定此卡的活動 |
| `paymentMethodId` | query | string | 只列綁定此支付方式的活動；none=適用直接刷卡的活動 |
| `range` | query | string | 計算區間（cycle / prevCycle / range） |
| `from` | query | datetime | range=range 時的起點 ISO 8601（含） |
| `to` | query | datetime | range=range 時的終點 ISO 8601（不含） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `range` | string | cycle / prevCycle / range |
| `from` | datetime \| null | 自訂起 |
| `to` | datetime \| null | 自訂迄 |
| `totals` | object |  |
| `events` | Event + object[] |  |

```json
{
  "range": "prevCycle",
  "from": null,
  "to": null,
  "totals": {
    "expected": 300,
    "received": 280,
    "spend": 6400
  },
  "events": [
    {
      "id": 12,
      "userId": 1,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "description": null,
      "note": "需登錄，名額 10 萬名",
      "startDate": "2026-10-01",
      "endDate": "2026-12-31",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "minimumSpend": "200.00",
      "minimumSpendScope": "perTransaction",
      "cycleType": "monthly",
      "cycleAnchorDay": 1,
      "matchUnspecifiedPayment": false,
      "requireMerchantMatch": false,
      "merchantKeywords": null,
      "excludeMerchantMatch": true,
      "excludeMerchantKeywords": "繳費\n儲值",
      "rewardRounding": "round",
      "rewardCalcMode": "aggregate",
      "rewardPrecision": 0,
      "requiresRegistration": true,
      "registeredAt": "2026-10-02",
      "sourceUrl": "https://example.com/promo",
      "cards": [
        {
          "id": 1,
          "name": "玉山 Pi 卡",
          "imageUrl": null,
          "color": "hsl(210,70%,55%)",
          "network": "jcb"
        }
      ],
      "paymentMethods": [
        {
          "id": 3,
          "name": "LINE Pay",
          "imageUrl": null
        }
      ],
      "needsRegistration": false,
      "timing": {
        "phase": "active",
        "daysUntilStart": 0,
        "daysLeft": 46,
        "progress": 49.5,
        "cycle": {
          "start": "2026-11-01",
          "end": "2026-11-30",
          "resetDate": "2026-12-01",
          "length": 30,
          "daysLeft": 16,
          "progress": 46.7,
          "endsWithEvent": false
        }
      },
      "usage": {
        "cycleStart": "2026-10-31T16:00:00.000Z",
        "cycleEnd": "2026-11-30T16:00:00.000Z",
        "rewardKind": "percent",
        "usedAmount": 5000,
        "txnCount": 3,
        "excludedCount": 1,
        "qualifyingCount": null,
        "estimatedReward": 250,
        "potentialReward": 250,
        "cap": 300,
        "capReached": false,
        "capUsedPercent": 83.33,
        "remainingReward": 50,
        "remainingCapAmount": 990,
        "remainingCapTransactions": null,
        "minimumSpend": 200,
        "minimumSpendScope": "perTransaction",
        "thresholdMet": true,
        "remainingToThreshold": 0,
        "effectiveRate": 5,
        "rewardRounding": "round",
        "rewardCalcMode": "aggregate",
        "rewardPrecision": 0,
        "txnRewards": null
      },
      "createdAt": "2026-10-01T02:00:00.000Z",
      "updatedAt": "2026-10-02T02:00:00.000Z",
      "period": {
        "start": "2026-10-01",
        "end": "2026-10-31"
      },
      "receipts": [
        {
          "id": 5,
          "eventId": 12,
          "eventTitle": "玉山 Pi 卡 LINE Pay 5%",
          "periodStart": "2026-10-01",
          "periodEnd": "2026-10-31",
          "expectedAmount": 300,
          "receivedAmount": 280,
          "difference": -20,
          "receivedDate": "2026-11-20",
          "note": "帳單回饋"
        }
      ],
      "reconciliation": {
        "expected": 300,
        "received": 280,
        "difference": -20
      }
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `RANGE_INVALID` | from 不早於 to |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback/rewards-audit' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/cashback/receipts` — 列出入帳紀錄

**認證**：登入 Session

所有活動的實際入帳紀錄，依入帳日新到舊。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `eventId` | query | integer | 只看某個活動 |
| `from` | query | date | 入帳日起 YYYY-MM-DD |
| `to` | query | date | 入帳日迄 YYYY-MM-DD（含） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `items` | Receipt[] |  |
| `totals` | object |  |

```json
{
  "items": [
    {
      "id": 5,
      "eventId": 12,
      "eventTitle": "玉山 Pi 卡 LINE Pay 5%",
      "periodStart": "2026-10-01",
      "periodEnd": "2026-10-31",
      "expectedAmount": 300,
      "receivedAmount": 280,
      "difference": -20,
      "receivedDate": "2026-11-20",
      "note": "帳單回饋"
    }
  ],
  "totals": {
    "received": 280,
    "expected": 300
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/cashback/receipts' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/cashback/{id}/receipts` — 記錄實際入帳

**認證**：登入 Session

沒帶 expectedAmount 時，系統依 periodStart~periodEnd 計算應得回饋並存成快照，之後交易變動不會改到這筆紀錄。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `periodStart` | date \| null | 核對期間起日 |
| `periodEnd` | date \| null | 核對期間迄日（含） |
| `receivedAmount` * | number | 實際入帳金額（必填） |
| `receivedDate` | date | 入帳日（預設今天） |
| `expectedAmount` | number \| null | 應得回饋；省略時系統依期間自動計算並存為快照 |
| `note` | string \| null | 備註 |
| `addToPoint` | boolean | true=同時加進活動設定的點數（新增一筆 earn 紀錄）、false=取消；省略時維持原狀，改金額會一起更新 |

```json
{
  "periodStart": "2026-10-01",
  "periodEnd": "2026-10-31",
  "receivedAmount": 280,
  "receivedDate": "2026-11-20",
  "note": "帳單回饋"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 入帳紀錄 ID |
| `eventId` | integer | 活動 ID |
| `eventTitle` | string \| null | 活動名稱 |
| `periodStart` | date \| null | 核對期間起日（含） |
| `periodEnd` | date \| null | 核對期間迄日（含） |
| `expectedAmount` | number \| null | 建立時系統計算的應得回饋 |
| `receivedAmount` | number | 實際入帳 |
| `difference` | number \| null | 實際 − 應得；負數代表少給 |
| `receivedDate` | date | 入帳日 |
| `note` | string \| null | 備註 |
| `addedToPoint` | boolean | 是否已同時加進活動設定的點數餘額 |

```json
{
  "id": 5,
  "eventId": 12,
  "eventTitle": "玉山 Pi 卡 LINE Pay 5%",
  "periodStart": "2026-10-01",
  "periodEnd": "2026-10-31",
  "expectedAmount": 300,
  "receivedAmount": 280,
  "difference": -20,
  "receivedDate": "2026-11-20",
  "note": "帳單回饋"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `RECEIVED_AMOUNT_REQUIRED` | 沒有實際入帳金額 |
| 400 | `DATE_RANGE_INVALID` | 迄日早於起日 |
| 400 | `POINT_NOT_LINKED` | addToPoint 但活動沒有設定點數 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |

**範例**

```bash
curl -X POST 'https://你的網域/api/cashback/1/receipts' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"periodStart":"2026-10-01","periodEnd":"2026-10-31","receivedAmount":280,"receivedDate":"2026-11-20","note":"帳單回饋"}'
```

### `PUT /api/cashback/{id}/receipts/{rid}` — 修改入帳紀錄（部分更新）

**認證**：登入 Session

修改期間且沒帶 expectedAmount 時會重新計算應得回饋。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |
| `rid` * | path | integer | 入帳紀錄 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `periodStart` | date \| null | 核對期間起日 |
| `periodEnd` | date \| null | 核對期間迄日（含） |
| `receivedAmount` * | number | 實際入帳金額（必填） |
| `receivedDate` | date | 入帳日（預設今天） |
| `expectedAmount` | number \| null | 應得回饋；省略時系統依期間自動計算並存為快照 |
| `note` | string \| null | 備註 |
| `addToPoint` | boolean | true=同時加進活動設定的點數（新增一筆 earn 紀錄）、false=取消；省略時維持原狀，改金額會一起更新 |

```json
{
  "receivedAmount": 300
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 入帳紀錄 ID |
| `eventId` | integer | 活動 ID |
| `eventTitle` | string \| null | 活動名稱 |
| `periodStart` | date \| null | 核對期間起日（含） |
| `periodEnd` | date \| null | 核對期間迄日（含） |
| `expectedAmount` | number \| null | 建立時系統計算的應得回饋 |
| `receivedAmount` | number | 實際入帳 |
| `difference` | number \| null | 實際 − 應得；負數代表少給 |
| `receivedDate` | date | 入帳日 |
| `note` | string \| null | 備註 |
| `addedToPoint` | boolean | 是否已同時加進活動設定的點數餘額 |

```json
{
  "id": 5,
  "eventId": 12,
  "eventTitle": "玉山 Pi 卡 LINE Pay 5%",
  "periodStart": "2026-10-01",
  "periodEnd": "2026-10-31",
  "expectedAmount": 300,
  "receivedAmount": 280,
  "difference": -20,
  "receivedDate": "2026-11-20",
  "note": "帳單回饋"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |
| 404 | `RECEIPT_NOT_FOUND` | 找不到此入帳紀錄 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/cashback/1/receipts/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"receivedAmount":300}'
```

### `DELETE /api/cashback/{id}/receipts/{rid}` — 刪除入帳紀錄

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 活動 ID |
| `rid` * | path | integer | 入帳紀錄 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此回饋活動 |
| 404 | `RECEIPT_NOT_FOUND` | 找不到此入帳紀錄 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/cashback/1/receipts/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 交易紀錄

交易的查詢、手動新增與統計（Session）。

### `GET /api/transactions` — 列出交易（分頁）

**認證**：登入 Session

每筆附 matchedEvents；summary 為整個篩選結果（非僅本頁）的筆數與金額合計。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `q` | query | string | 關鍵字（比對備註、卡片名稱、支付方式名稱） |
| `cardId` | query | integer | 卡片 ID |
| `paymentMethodId` | query | string | 支付方式 ID；none=未使用電子支付 |
| `from` | query | datetime | 交易時間起（ISO 8601，含） |
| `to` | query | datetime | 交易時間迄（ISO 8601，含） |
| `minAmount` | query | number | 金額下限 |
| `maxAmount` | query | number | 金額上限 |
| `source` | query | string | 來源（api / manual） |
| `page` | query | integer | 頁碼（從 1 開始） |
| `pageSize` | query | integer | 每頁筆數 |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `items` | Transaction[] |  |
| `total` | integer | 總筆數 |
| `page` | integer | 頁碼 |
| `pageSize` | integer | 每頁 |
| `summary` | object |  |

```json
{
  "items": [
    {
      "id": 501,
      "cardId": 1,
      "card": {
        "id": 1,
        "name": "玉山 Pi 卡",
        "imageUrl": null,
        "network": "jcb",
        "color": "hsl(210,70%,55%)",
        "lastFour": "1234"
      },
      "paymentMethodId": 3,
      "paymentMethod": {
        "id": 3,
        "name": "LINE Pay",
        "imageUrl": null
      },
      "amount": "1280.00",
      "transactionAt": "2026-11-15T05:05:00.000Z",
      "note": "全聯 信義店",
      "latitude": 25.033,
      "longitude": 121.5654,
      "externalRef": "ledger-8831",
      "source": "api",
      "rawCardName": "玉山 Pi 卡",
      "rawPaymentMethodName": "LINE Pay",
      "matchedEvents": [
        {
          "id": 12,
          "title": "玉山 Pi 卡 LINE Pay 5%",
          "cashbackPercent": "5.000",
          "cashbackFixed": null,
          "rewardType": "cash",
          "maxReward": "300.00",
          "estimatedReward": 64,
          "matchedKeyword": null
        }
      ],
      "createdAt": "2026-11-15T05:05:01.000Z",
      "updatedAt": "2026-11-15T05:05:01.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20,
  "summary": {
    "count": 1,
    "totalAmount": 1280
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_FROM` | from 無法解析 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/transactions' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/transactions` — 手動新增交易

**認證**：登入 Session

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `cardId` | integer | 卡片 ID（新增必填） |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `amount` | number | 金額 > 0（新增必填） |
| `transactionAt` | datetime | 交易時間 ISO 8601（預設現在） |
| `note` | string \| null | 備註 / 商家 |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |

```json
{
  "cardId": 1,
  "paymentMethodId": 3,
  "amount": 1280,
  "transactionAt": "2026-11-15T13:05:00+08:00",
  "note": "全聯"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 501,
  "cardId": 1,
  "card": {
    "id": 1,
    "name": "玉山 Pi 卡",
    "imageUrl": null,
    "network": "jcb",
    "color": "hsl(210,70%,55%)",
    "lastFour": "1234"
  },
  "paymentMethodId": 3,
  "paymentMethod": {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null
  },
  "amount": "1280.00",
  "transactionAt": "2026-11-15T05:05:00.000Z",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": null,
  "source": "manual",
  "rawCardName": "玉山 Pi 卡",
  "rawPaymentMethodName": "LINE Pay",
  "matchedEvents": [
    {
      "id": 12,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "estimatedReward": 64,
      "matchedKeyword": null
    }
  ],
  "createdAt": "2026-11-15T05:05:01.000Z",
  "updatedAt": "2026-11-15T05:05:01.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `CARD_ID_REQUIRED` | 沒有選卡片 |
| 400 | `CARD_NOT_FOUND` | 卡片不存在 |
| 400 | `PAYMENT_METHOD_NOT_FOUND` | 支付方式不存在 |
| 400 | `AMOUNT_INVALID` | 金額不合法 |
| 400 | `LOCATION_INCOMPLETE` | 經緯度只給一個 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/transactions' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"cardId":1,"paymentMethodId":3,"amount":1280,"transactionAt":"2026-11-15T13:05:00+08:00","note":"全聯"}'
```

### `GET /api/transactions/stats` — 消費統計

**認證**：登入 Session

依卡片、支付方式、日期分組的金額與筆數（篩選條件同列表）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `q` | query | string | 關鍵字（比對備註、卡片名稱、支付方式名稱） |
| `cardId` | query | integer | 卡片 ID |
| `paymentMethodId` | query | string | 支付方式 ID；none=未使用電子支付 |
| `from` | query | datetime | 交易時間起（ISO 8601，含） |
| `to` | query | datetime | 交易時間迄（ISO 8601，含） |
| `minAmount` | query | number | 金額下限 |
| `maxAmount` | query | number | 金額上限 |
| `source` | query | string | 來源（api / manual） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `totalAmount` | number | 合計 |
| `count` | integer | 筆數 |
| `byCard` | object[] |  |
| `byPaymentMethod` | object[] |  |
| `byDay` | object[] |  |

```json
{
  "totalAmount": 18320,
  "count": 27,
  "byCard": [
    {
      "cardId": 1,
      "name": "玉山 Pi 卡",
      "total": 12000,
      "count": 15
    }
  ],
  "byPaymentMethod": [
    {
      "paymentMethodId": null,
      "name": null,
      "total": 9000,
      "count": 10
    }
  ],
  "byDay": [
    {
      "date": "2026-11-15",
      "total": 1280,
      "count": 1
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/transactions/stats' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/transactions/locations` — 有經緯度的交易（地圖用）

**認證**：登入 Session

不分頁（最多 5000 筆），篩選條件同列表。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `q` | query | string | 關鍵字（比對備註、卡片名稱、支付方式名稱） |
| `cardId` | query | integer | 卡片 ID |
| `paymentMethodId` | query | string | 支付方式 ID；none=未使用電子支付 |
| `from` | query | datetime | 交易時間起（ISO 8601，含） |
| `to` | query | datetime | 交易時間迄（ISO 8601，含） |
| `minAmount` | query | number | 金額下限 |
| `maxAmount` | query | number | 金額上限 |
| `source` | query | string | 來源（api / manual） |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
[
  {
    "id": 501,
    "cardId": 1,
    "card": {
      "id": 1,
      "name": "玉山 Pi 卡",
      "imageUrl": null,
      "network": "jcb",
      "color": "hsl(210,70%,55%)",
      "lastFour": "1234"
    },
    "paymentMethodId": 3,
    "paymentMethod": {
      "id": 3,
      "name": "LINE Pay",
      "imageUrl": null
    },
    "amount": "1280.00",
    "transactionAt": "2026-11-15T05:05:00.000Z",
    "note": "全聯 信義店",
    "latitude": 25.033,
    "longitude": 121.5654,
    "externalRef": "ledger-8831",
    "source": "api",
    "rawCardName": "玉山 Pi 卡",
    "rawPaymentMethodName": "LINE Pay",
    "matchedEvents": [
      {
        "id": 12,
        "title": "玉山 Pi 卡 LINE Pay 5%",
        "cashbackPercent": "5.000",
        "cashbackFixed": null,
        "rewardType": "cash",
        "maxReward": "300.00",
        "estimatedReward": 64,
        "matchedKeyword": null
      }
    ],
    "createdAt": "2026-11-15T05:05:01.000Z",
    "updatedAt": "2026-11-15T05:05:01.000Z"
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/transactions/locations' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/transactions/{id}` — 取得單筆交易

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 交易 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 501,
  "cardId": 1,
  "card": {
    "id": 1,
    "name": "玉山 Pi 卡",
    "imageUrl": null,
    "network": "jcb",
    "color": "hsl(210,70%,55%)",
    "lastFour": "1234"
  },
  "paymentMethodId": 3,
  "paymentMethod": {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null
  },
  "amount": "1280.00",
  "transactionAt": "2026-11-15T05:05:00.000Z",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": "ledger-8831",
  "source": "api",
  "rawCardName": "玉山 Pi 卡",
  "rawPaymentMethodName": "LINE Pay",
  "matchedEvents": [
    {
      "id": 12,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "estimatedReward": 64,
      "matchedKeyword": null
    }
  ],
  "createdAt": "2026-11-15T05:05:01.000Z",
  "updatedAt": "2026-11-15T05:05:01.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此筆交易 |

**範例**

```bash
curl -X GET 'https://你的網域/api/transactions/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `PUT /api/transactions/{id}` — 修改交易（部分更新）

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 交易 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `cardId` | integer | 卡片 ID（新增必填） |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `amount` | number | 金額 > 0（新增必填） |
| `transactionAt` | datetime | 交易時間 ISO 8601（預設現在） |
| `note` | string \| null | 備註 / 商家 |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |

```json
{
  "amount": 1180,
  "note": "全聯（退一項）"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 交易 ID |
| `cardId` | integer | 卡片 ID |
| `card` | CardRef |  |
| `paymentMethodId` | integer \| null | 支付方式 ID；null=未使用電子支付 |
| `paymentMethod` | PaymentMethodRef |  |
| `amount` | string | 金額（DECIMAL 字串） |
| `transactionAt` | datetime | 交易時間 |
| `note` | string \| null | 備註 / 商家名稱（商家限定與排除比對的主要依據） |
| `latitude` | number \| null | 緯度 |
| `longitude` | number \| null | 經度 |
| `externalRef` | string \| null | 外部系統交易 ID |
| `source` | string | 來源（api / manual） |
| `rawCardName` | string \| null | 回報當下的卡片名稱原文 |
| `rawPaymentMethodName` | string \| null | 回報當下的支付方式名稱原文 |
| `matchedEvents` | object[] |  |
| `createdAt` | datetime | 建立時間 |
| `updatedAt` | datetime | 更新時間 |

```json
{
  "id": 501,
  "cardId": 1,
  "card": {
    "id": 1,
    "name": "玉山 Pi 卡",
    "imageUrl": null,
    "network": "jcb",
    "color": "hsl(210,70%,55%)",
    "lastFour": "1234"
  },
  "paymentMethodId": 3,
  "paymentMethod": {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null
  },
  "amount": "1280.00",
  "transactionAt": "2026-11-15T05:05:00.000Z",
  "note": "全聯 信義店",
  "latitude": 25.033,
  "longitude": 121.5654,
  "externalRef": "ledger-8831",
  "source": "api",
  "rawCardName": "玉山 Pi 卡",
  "rawPaymentMethodName": "LINE Pay",
  "matchedEvents": [
    {
      "id": 12,
      "title": "玉山 Pi 卡 LINE Pay 5%",
      "cashbackPercent": "5.000",
      "cashbackFixed": null,
      "rewardType": "cash",
      "maxReward": "300.00",
      "estimatedReward": 64,
      "matchedKeyword": null
    }
  ],
  "createdAt": "2026-11-15T05:05:01.000Z",
  "updatedAt": "2026-11-15T05:05:01.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `AMOUNT_INVALID` | 金額不合法 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此筆交易 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/transactions/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"amount":1180,"note":"全聯（退一項）"}'
```

### `DELETE /api/transactions/{id}` — 刪除交易

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 交易 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此筆交易 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/transactions/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## API 金鑰

管理外部串接用的 API 金鑰（Session）。

### `GET /api/transactions/api-keys` — 列出 API 金鑰

**認證**：登入 Session

只回傳遮罩後的金鑰。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 金鑰 ID |
| `name` | string | 名稱 |
| `keyMask` | string | 遮罩後的金鑰（頭尾片段） |
| `scope` | string | full=讀取與回報、read=只能讀取、lists=只能讀卡片與支付清單（full / read / lists） |
| `isActive` | boolean | 是否啟用 |
| `lastUsedAt` | datetime \| null | 最後使用時間 |
| `createdAt` | datetime | 建立時間 |

```json
[
  {
    "id": 1,
    "name": "記帳 App",
    "keyMask": "mcb_…x9Zk",
    "scope": "full",
    "isActive": true,
    "lastUsedAt": "2026-11-15T05:05:01.000Z",
    "createdAt": "2026-10-01T00:00:00.000Z"
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/transactions/api-keys' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/transactions/api-keys` — 建立 API 金鑰

**認證**：登入 Session

**明碼 token 只會在這次回應出現一次**，之後只存 SHA-256 雜湊，無法再查看。外部串接（/api/ingest/*、/api/external/*、/mcp）都用這把金鑰；`scope` 省略時為 full。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` * | string | 名稱（最多 120 字） |
| `scope` | string | full=讀取與回報、read=只能讀取、lists=只能讀卡片與支付清單（full / read / lists） |

```json
{
  "name": "記帳 App",
  "scope": "full"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 金鑰 ID |
| `name` | string | 名稱 |
| `keyMask` | string | 遮罩後的金鑰（頭尾片段） |
| `scope` | string | full=讀取與回報、read=只能讀取、lists=只能讀卡片與支付清單（full / read / lists） |
| `isActive` | boolean | 是否啟用 |
| `lastUsedAt` | datetime \| null | 最後使用時間 |
| `createdAt` | datetime | 建立時間 |
| `token` | string | 完整金鑰，請立即保存 |

```json
{
  "id": 2,
  "name": "記帳 App",
  "keyMask": "mcb_…x9Zk",
  "scope": "full",
  "isActive": true,
  "lastUsedAt": null,
  "createdAt": "2026-11-15T05:00:00.000Z",
  "token": "mcb_8c1Vw0…完整 43 字元…x9Zk"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `NAME_REQUIRED` | 沒有名稱 |
| 400 | `NAME_TOO_LONG` | 名稱過長 |
| 400 | `INVALID_SCOPE` | scope 不是 full / read / lists |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/transactions/api-keys' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"記帳 App","scope":"full"}'
```

### `PUT /api/transactions/api-keys/{keyId}` — 改名 / 改權限 / 啟用 / 停用金鑰

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `keyId` * | path | integer | API 金鑰 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 新名稱 |
| `scope` | string | full=讀取與回報、read=只能讀取、lists=只能讀卡片與支付清單（full / read / lists） |
| `isActive` | boolean | 啟用狀態 |

```json
{
  "isActive": false
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 金鑰 ID |
| `name` | string | 名稱 |
| `keyMask` | string | 遮罩後的金鑰（頭尾片段） |
| `scope` | string | full=讀取與回報、read=只能讀取、lists=只能讀卡片與支付清單（full / read / lists） |
| `isActive` | boolean | 是否啟用 |
| `lastUsedAt` | datetime \| null | 最後使用時間 |
| `createdAt` | datetime | 建立時間 |

```json
{
  "id": 2,
  "name": "記帳 App",
  "keyMask": "mcb_…x9Zk",
  "scope": "full",
  "isActive": false,
  "lastUsedAt": null,
  "createdAt": "2026-11-15T05:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_SCOPE` | scope 不是 full / read / lists |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此金鑰 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/transactions/api-keys/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"isActive":false}'
```

### `DELETE /api/transactions/api-keys/{keyId}` — 刪除金鑰

**認證**：登入 Session

使用此金鑰的呼叫會立即失效。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `keyId` * | path | integer | API 金鑰 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此金鑰 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/transactions/api-keys/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 點數

點數餘額時間軸與到期提醒（Session）。

### `GET /api/points` — 列出點數

**認證**：登入 Session

含換算價值、本月獲得/使用與最近到期提醒。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 點數 ID |
| `name` | string | 名稱 |
| `issuer` | string \| null | 發行單位 |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `currentBalance` | number | 目前餘額（由歷史紀錄重算） |
| `valuePerPoint` | number \| null | 每點約值多少新台幣 |
| `value` | number \| null | 換算新台幣價值 = 餘額 × valuePerPoint |
| `expiryRule` | PointExpiryRule | 效期規則，依 type 使用不同欄位 |
| `expiryRuleText` | string \| null | 效期規則的中文說明 |
| `note` | string \| null | 備註 |
| `monthEarned` | number | 本月獲得（列表時提供） |
| `monthSpent` | number | 本月使用（列表時提供） |
| `monthNet` | number | 本月淨增減 = 獲得 − 使用 ± 校正；建立點數時的初始餘額不算（列表時提供） |
| `nextExpiry` | object \| null | 最近一筆到期：啟用中的提醒或依規則估算（列表時提供） |

```json
[
  {
    "id": 4,
    "name": "全聯福利點",
    "issuer": "全聯",
    "imageUrl": null,
    "color": "hsl(20,70%,55%)",
    "currentBalance": 1350,
    "valuePerPoint": 1,
    "value": 1350,
    "expiryRule": {
      "type": "yearly",
      "years": 1,
      "month": 12,
      "day": 31
    },
    "expiryRuleText": "獲得的隔年 12/31 到期",
    "note": null,
    "monthEarned": 120,
    "monthSpent": 0,
    "monthNet": 120,
    "nextExpiry": {
      "id": 9,
      "estimated": false,
      "amount": 215,
      "usedAmount": 80,
      "remaining": 135,
      "expiryDate": "2026-12-31",
      "daysLeft": 46
    }
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/points' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/points` — 新增點數

**認證**：登入 Session

可用 multipart/form-data 一併上傳圖片；初始餘額會建立一筆「直接設定」紀錄。

**Request body**（JSON 或 multipart/form-data）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 名稱（必填） |
| `issuer` | string | 發行單位 |
| `currentBalance` | number | 建立時的初始餘額（僅新增時） |
| `valuePerPoint` | number | 每點約值多少新台幣 |
| `expiryRule` | string | 效期規則 PointExpiryRule（multipart 時傳 JSON 字串；空字串=不估算） |
| `note` | string | 備註 |
| `image` | file | 圖片（multipart） |
| `removeImage` | boolean | true=移除圖片 |

```json
{
  "name": "全聯福利點",
  "issuer": "全聯",
  "currentBalance": 1230,
  "valuePerPoint": 1
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 點數 ID |
| `name` | string | 名稱 |
| `issuer` | string \| null | 發行單位 |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `currentBalance` | number | 目前餘額（由歷史紀錄重算） |
| `valuePerPoint` | number \| null | 每點約值多少新台幣 |
| `value` | number \| null | 換算新台幣價值 = 餘額 × valuePerPoint |
| `expiryRule` | PointExpiryRule | 效期規則，依 type 使用不同欄位 |
| `expiryRuleText` | string \| null | 效期規則的中文說明 |
| `note` | string \| null | 備註 |
| `monthEarned` | number | 本月獲得（列表時提供） |
| `monthSpent` | number | 本月使用（列表時提供） |
| `monthNet` | number | 本月淨增減 = 獲得 − 使用 ± 校正；建立點數時的初始餘額不算（列表時提供） |
| `nextExpiry` | object \| null | 最近一筆到期：啟用中的提醒或依規則估算（列表時提供） |

```json
{
  "id": 4,
  "name": "全聯福利點",
  "issuer": "全聯",
  "imageUrl": null,
  "color": "hsl(20,70%,55%)",
  "currentBalance": 1350,
  "valuePerPoint": 1,
  "value": 1350,
  "expiryRule": {
    "type": "yearly",
    "years": 1,
    "month": 12,
    "day": 31
  },
  "expiryRuleText": "獲得的隔年 12/31 到期",
  "note": null,
  "monthEarned": 120,
  "monthSpent": 0,
  "monthNet": 120,
  "nextExpiry": {
    "id": 9,
    "estimated": false,
    "amount": 215,
    "usedAmount": 80,
    "remaining": 135,
    "expiryDate": "2026-12-31",
    "daysLeft": 46
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `NAME_REQUIRED` | 沒有名稱 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 413 | `LIMIT_FILE_SIZE` | 圖片超過 4MB |

**範例**

```bash
curl -X POST 'https://你的網域/api/points' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"全聯福利點","issuer":"全聯","currentBalance":1230,"valuePerPoint":1}'
```

### `GET /api/points/summary` — 點數總覽統計

**認證**：登入 Session

全部點數合計、本月增減（獲得 / 使用 / 校正）與 30 天內需盡快使用的到期點數（已扣除分次使用的部分）。有設定效期規則的點數會加上估算的到期批次，同一種點數依「已過 / 7 天內 / 30 天內」合併。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `pointCount` | integer | 點數種類 |
| `totalBalance` | number | 全部點數餘額合計 |
| `totalValue` | number \| null | 可換算的總價值（新台幣）；都沒設定換算時為 null |
| `month` | object |  |
| `expiring` | object |  |

```json
{
  "pointCount": 3,
  "totalBalance": 5230,
  "totalValue": 2150,
  "month": {
    "key": "2026-11",
    "earned": 160,
    "spent": 80,
    "adjusted": -12,
    "net": 68
  },
  "expiring": {
    "within7": 135,
    "within30": 335,
    "overdue": 0,
    "items": [
      {
        "expiryId": 9,
        "estimated": false,
        "pointId": 4,
        "pointName": "全聯福利點",
        "imageUrl": null,
        "amount": 215,
        "usedAmount": 80,
        "remaining": 135,
        "expiryDate": "2026-11-20",
        "lastExpiryDate": "2026-11-20",
        "daysLeft": 5,
        "extendBy": null
      }
    ]
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/summary' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/points/trend` — 點數水位趨勢

**認證**：登入 Session

每日結束時的餘額。約 3 個月內為每日、2 年內為每週、更長為每 30 天一點；從第一筆紀錄開始。全部合計時，點數在第一筆紀錄之前以其初始餘額計（加入點數不算增加）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `range` | query | string | 期間（30d / 90d / 1y / all） |
| `pointId` | query | integer | 只看某一種點數；不填=全部合計 |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `range` | string | 期間 |
| `stepDays` | integer | 每點間隔天數 |
| `from` | date \| null | 起日 |
| `to` | date \| null | 迄日 |
| `change` | number | 期間增減 |
| `items` | object[] |  |

```json
{
  "range": "30d",
  "stepDays": 1,
  "from": "2026-11-14",
  "to": "2026-11-15",
  "change": 120,
  "items": [
    {
      "date": "2026-11-14",
      "balance": 1230,
      "value": 1230
    },
    {
      "date": "2026-11-15",
      "balance": 1350,
      "value": 1350
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_RANGE` | range 錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/trend' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/points/expiry-preview` — 試算效期規則

**認證**：登入 Session

檢查規則並回傳中文說明，以及今天獲得的點數會在哪天到期。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `rule` | query | string | PointExpiryRule 的 JSON 字串 |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `rule` | PointExpiryRule | 效期規則，依 type 使用不同欄位 |
| `text` | string \| null | 中文說明 |
| `ifEarnedToday` | date \| null | 今天獲得的點數的到期日 |

```json
{
  "rule": {
    "type": "after",
    "value": 180,
    "unit": "day",
    "monthEnd": false
  },
  "text": "獲得後 180 天到期",
  "ifEarnedToday": "2027-05-14"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_EXPIRY_RULE` | 規則錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/expiry-preview' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/points/{id}` — 取得單一點數

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 點數 ID |
| `name` | string | 名稱 |
| `issuer` | string \| null | 發行單位 |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `currentBalance` | number | 目前餘額（由歷史紀錄重算） |
| `valuePerPoint` | number \| null | 每點約值多少新台幣 |
| `value` | number \| null | 換算新台幣價值 = 餘額 × valuePerPoint |
| `expiryRule` | PointExpiryRule | 效期規則，依 type 使用不同欄位 |
| `expiryRuleText` | string \| null | 效期規則的中文說明 |
| `note` | string \| null | 備註 |
| `monthEarned` | number | 本月獲得（列表時提供） |
| `monthSpent` | number | 本月使用（列表時提供） |
| `monthNet` | number | 本月淨增減 = 獲得 − 使用 ± 校正；建立點數時的初始餘額不算（列表時提供） |
| `nextExpiry` | object \| null | 最近一筆到期：啟用中的提醒或依規則估算（列表時提供） |

```json
{
  "id": 4,
  "name": "全聯福利點",
  "issuer": "全聯",
  "imageUrl": null,
  "color": "hsl(20,70%,55%)",
  "currentBalance": 1350,
  "valuePerPoint": 1,
  "value": 1350,
  "expiryRule": {
    "type": "yearly",
    "years": 1,
    "month": 12,
    "day": 31
  },
  "expiryRuleText": "獲得的隔年 12/31 到期",
  "note": null,
  "monthEarned": 120,
  "monthSpent": 0,
  "monthNet": 120,
  "nextExpiry": {
    "id": 9,
    "estimated": false,
    "amount": 215,
    "usedAmount": 80,
    "remaining": 135,
    "expiryDate": "2026-12-31",
    "daysLeft": 46
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `PUT /api/points/{id}` — 修改點數資料

**認證**：登入 Session

只改名稱/單位/價值/圖片；餘額請透過歷史紀錄調整。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**Request body**（JSON 或 multipart/form-data）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 名稱（必填） |
| `issuer` | string | 發行單位 |
| `currentBalance` | number | 建立時的初始餘額（僅新增時） |
| `valuePerPoint` | number | 每點約值多少新台幣 |
| `expiryRule` | string | 效期規則 PointExpiryRule（multipart 時傳 JSON 字串；空字串=不估算） |
| `note` | string | 備註 |
| `image` | file | 圖片（multipart） |
| `removeImage` | boolean | true=移除圖片 |

```json
{
  "valuePerPoint": 0.5
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 點數 ID |
| `name` | string | 名稱 |
| `issuer` | string \| null | 發行單位 |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `currentBalance` | number | 目前餘額（由歷史紀錄重算） |
| `valuePerPoint` | number \| null | 每點約值多少新台幣 |
| `value` | number \| null | 換算新台幣價值 = 餘額 × valuePerPoint |
| `expiryRule` | PointExpiryRule | 效期規則，依 type 使用不同欄位 |
| `expiryRuleText` | string \| null | 效期規則的中文說明 |
| `note` | string \| null | 備註 |
| `monthEarned` | number | 本月獲得（列表時提供） |
| `monthSpent` | number | 本月使用（列表時提供） |
| `monthNet` | number | 本月淨增減 = 獲得 − 使用 ± 校正；建立點數時的初始餘額不算（列表時提供） |
| `nextExpiry` | object \| null | 最近一筆到期：啟用中的提醒或依規則估算（列表時提供） |

```json
{
  "id": 4,
  "name": "全聯福利點",
  "issuer": "全聯",
  "imageUrl": null,
  "color": "hsl(20,70%,55%)",
  "currentBalance": 1350,
  "valuePerPoint": 1,
  "value": 1350,
  "expiryRule": {
    "type": "yearly",
    "years": 1,
    "month": 12,
    "day": 31
  },
  "expiryRuleText": "獲得的隔年 12/31 到期",
  "note": null,
  "monthEarned": 120,
  "monthSpent": 0,
  "monthNet": 120,
  "nextExpiry": {
    "id": 9,
    "estimated": false,
    "amount": 215,
    "usedAmount": 80,
    "remaining": 135,
    "expiryDate": "2026-12-31",
    "daysLeft": 46
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/points/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"valuePerPoint":0.5}'
```

### `DELETE /api/points/{id}` — 刪除點數

**認證**：登入 Session

連同所有歷史紀錄與到期提醒。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/points/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/points/{id}/histories` — 時間軸與月統計

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `point` | Point |  |
| `histories` | PointHistory[] |  |
| `stats` | object[] |  |

```json
{
  "point": {
    "id": 4,
    "name": "全聯福利點",
    "issuer": "全聯",
    "imageUrl": null,
    "color": "hsl(20,70%,55%)",
    "currentBalance": 1350,
    "valuePerPoint": 1,
    "value": 1350,
    "expiryRule": {
      "type": "yearly",
      "years": 1,
      "month": 12,
      "day": 31
    },
    "expiryRuleText": "獲得的隔年 12/31 到期",
    "note": null,
    "monthEarned": 120,
    "monthSpent": 0,
    "monthNet": 120,
    "nextExpiry": {
      "id": 9,
      "estimated": false,
      "amount": 215,
      "usedAmount": 80,
      "remaining": 135,
      "expiryDate": "2026-12-31",
      "daysLeft": 46
    }
  },
  "histories": [
    {
      "id": 77,
      "pointId": 4,
      "changeType": "earn",
      "delta": 120,
      "targetBalance": null,
      "balanceAfter": 1350,
      "occurredAt": "2026-11-15T05:00:00.000Z",
      "note": "購物累積"
    }
  ],
  "stats": [
    {
      "period": "2026-11",
      "earned": 120,
      "spent": 0,
      "net": 120
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/1/histories' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/points/{id}/histories` — 新增點數紀錄

**認證**：登入 Session

set=宣告當下餘額（之後插入更早的紀錄也不會改變這個值）；earn/spend=增減。新增後整條時間軸自動重算。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `changeType` * | string | set / earn / spend（set / earn / spend） |
| `amount` * | number | 數量（set 時為當下餘額） |
| `occurredAt` | datetime | 發生時間 ISO 8601（預設現在） |
| `note` | string | 備註 |

```json
{
  "changeType": "earn",
  "amount": 120,
  "occurredAt": "2026-11-15T13:00:00+08:00",
  "note": "購物累積"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `history` | PointHistory |  |
| `currentBalance` | number | 重算後餘額 |

```json
{
  "ok": true,
  "history": {
    "id": 77,
    "pointId": 4,
    "changeType": "earn",
    "delta": 120,
    "targetBalance": null,
    "balanceAfter": 1350,
    "occurredAt": "2026-11-15T05:00:00.000Z",
    "note": "購物累積"
  },
  "currentBalance": 1350
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_CHANGE_TYPE` | changeType 錯誤 |
| 400 | `INVALID_AMOUNT` | 數量錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X POST 'https://你的網域/api/points/1/histories' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"changeType":"earn","amount":120,"occurredAt":"2026-11-15T13:00:00+08:00","note":"購物累積"}'
```

### `PUT /api/points/{id}/histories/{hid}` — 修改點數紀錄（部分更新）

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |
| `hid` * | path | integer | 紀錄 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `changeType` * | string | set / earn / spend（set / earn / spend） |
| `amount` * | number | 數量（set 時為當下餘額） |
| `occurredAt` | datetime | 發生時間 ISO 8601（預設現在） |
| `note` | string | 備註 |

```json
{
  "amount": 150
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `history` | PointHistory |  |
| `currentBalance` | number | 重算後餘額 |

```json
{
  "ok": true,
  "history": {
    "id": 77,
    "pointId": 4,
    "changeType": "earn",
    "delta": 120,
    "targetBalance": null,
    "balanceAfter": 1350,
    "occurredAt": "2026-11-15T05:00:00.000Z",
    "note": "購物累積"
  },
  "currentBalance": 1380
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |
| 404 | `HISTORY_NOT_FOUND` | 找不到此紀錄 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/points/1/histories/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"amount":150}'
```

### `DELETE /api/points/{id}/histories/{hid}` — 刪除點數紀錄

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |
| `hid` * | path | integer | 紀錄 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `currentBalance` | number | 重算後餘額 |

```json
{
  "ok": true,
  "currentBalance": 1230
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |
| 404 | `HISTORY_NOT_FOUND` | 找不到此紀錄 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/points/1/histories/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/points/{id}/expiry-estimates` — 依效期規則估算到期批次

**認證**：登入 Session

由時間軸推算：使用時先扣最快到期的；已設定到期提醒的數量不重複計算。沒有設定規則時 items 為空。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `rule` | PointExpiryRule | 效期規則，依 type 使用不同欄位 |
| `text` | string \| null | 規則說明 |
| `items` | object[] |  |

```json
{
  "rule": {
    "type": "yearly",
    "years": 1,
    "month": 12,
    "day": 31
  },
  "text": "獲得的隔年 12/31 到期",
  "items": [
    {
      "expiryDate": "2027-12-31",
      "amount": 1215,
      "daysLeft": 411,
      "earnedFrom": "2026-02-01",
      "earnedTo": "2026-11-15",
      "approximate": true,
      "extendBy": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/1/expiry-estimates' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/points/{id}/expiries` — 列出到期提醒

**認證**：登入 Session

含已使用 / 剩餘數量與每次使用的歷程（usages）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 提醒 ID |
| `pointId` | integer | 點數 ID |
| `amount` | number | 到期數量（原始） |
| `expiryDate` | date | 到期日 |
| `usedAmount` | number | 已使用（各次使用加總） |
| `remaining` | number | 剩餘未使用 = amount − usedAmount |
| `status` | string | active=提醒中；dismissed=已用完（自動）或手動解除（active / dismissed） |
| `daysLeft` | integer | 距到期天數（負數=已過期） |
| `note` | string \| null | 備註 |
| `usages` | PointExpiryUsage[] |  |

```json
[
  {
    "id": 9,
    "pointId": 4,
    "userId": 1,
    "amount": 215,
    "usedAmount": 80,
    "remaining": 135,
    "expiryDate": "2026-12-31",
    "status": "active",
    "daysLeft": 46,
    "note": null,
    "usages": [
      {
        "id": 31,
        "expiryId": 9,
        "pointId": 4,
        "userId": 1,
        "amount": 80,
        "usedAt": "2026-11-15T05:00:00.000Z",
        "historyId": 78,
        "note": "全聯折抵"
      }
    ]
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X GET 'https://你的網域/api/points/1/expiries' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/points/{id}/expiries` — 新增到期提醒

**認證**：登入 Session

每天 21:00 推播會提醒 7 天內到期的點數（依規則估算的另在 30 天前提醒一次）。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `amount` | number | 到期數量 |
| `expiryDate` | date | 到期日 |
| `status` | string | active / dismissed（僅修改時）（active / dismissed） |
| `note` | string \| null | 備註 |

```json
{
  "amount": 215,
  "expiryDate": "2026-12-31"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 提醒 ID |
| `pointId` | integer | 點數 ID |
| `amount` | number | 到期數量（原始） |
| `expiryDate` | date | 到期日 |
| `usedAmount` | number | 已使用（各次使用加總） |
| `remaining` | number | 剩餘未使用 = amount − usedAmount |
| `status` | string | active=提醒中；dismissed=已用完（自動）或手動解除（active / dismissed） |
| `daysLeft` | integer | 距到期天數（負數=已過期） |
| `note` | string \| null | 備註 |
| `usages` | PointExpiryUsage[] |  |

```json
{
  "id": 9,
  "pointId": 4,
  "userId": 1,
  "amount": 215,
  "usedAmount": 80,
  "remaining": 135,
  "expiryDate": "2026-12-31",
  "status": "active",
  "daysLeft": 46,
  "note": null,
  "usages": [
    {
      "id": 31,
      "expiryId": 9,
      "pointId": 4,
      "userId": 1,
      "amount": 80,
      "usedAt": "2026-11-15T05:00:00.000Z",
      "historyId": 78,
      "note": "全聯折抵"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `AMOUNT_AND_DATE_REQUIRED` | 缺少數量或日期 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |

**範例**

```bash
curl -X POST 'https://你的網域/api/points/1/expiries' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"amount":215,"expiryDate":"2026-12-31"}'
```

### `PUT /api/points/{id}/expiries/{eid}` — 修改到期提醒 / 標記已使用

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |
| `eid` * | path | integer | 到期提醒 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `amount` | number | 到期數量 |
| `expiryDate` | date | 到期日 |
| `status` | string | active / dismissed（僅修改時）（active / dismissed） |
| `note` | string \| null | 備註 |

```json
{
  "status": "dismissed"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 提醒 ID |
| `pointId` | integer | 點數 ID |
| `amount` | number | 到期數量（原始） |
| `expiryDate` | date | 到期日 |
| `usedAmount` | number | 已使用（各次使用加總） |
| `remaining` | number | 剩餘未使用 = amount − usedAmount |
| `status` | string | active=提醒中；dismissed=已用完（自動）或手動解除（active / dismissed） |
| `daysLeft` | integer | 距到期天數（負數=已過期） |
| `note` | string \| null | 備註 |
| `usages` | PointExpiryUsage[] |  |

```json
{
  "id": 9,
  "pointId": 4,
  "userId": 1,
  "amount": 215,
  "usedAmount": 80,
  "remaining": 135,
  "expiryDate": "2026-12-31",
  "status": "dismissed",
  "daysLeft": 46,
  "note": null,
  "usages": [
    {
      "id": 31,
      "expiryId": 9,
      "pointId": 4,
      "userId": 1,
      "amount": 80,
      "usedAt": "2026-11-15T05:00:00.000Z",
      "historyId": 78,
      "note": "全聯折抵"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_STATUS` | status 錯誤 |
| 400 | `AMOUNT_BELOW_USED` | 到期數量少於已使用的數量 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |
| 404 | `EXPIRY_NOT_FOUND` | 找不到此提醒 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/points/1/expiries/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"status":"dismissed"}'
```

### `DELETE /api/points/{id}/expiries/{eid}` — 刪除到期提醒

**認證**：登入 Session

一併刪除使用歷程；已建立的「使用」點數紀錄會保留在時間軸。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |
| `eid` * | path | integer | 到期提醒 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |
| 404 | `EXPIRY_NOT_FOUND` | 找不到此提醒 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/points/1/expiries/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/points/{id}/expiries/{eid}/usages` — 記錄使用到期點數（可分次）

**認證**：登入 Session

例如 128 點到期，先用 80 → 剩 48。deductBalance（預設 true）會同時在時間軸新增一筆 spend 紀錄並重算餘額；用完時提醒自動解除。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |
| `eid` * | path | integer | 到期提醒 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `amount` * | number | 這次使用的點數（不可超過剩餘） |
| `usedAt` | datetime | 使用時間，預設現在 |
| `note` | string \| null | 備註 |
| `deductBalance` | boolean | 是否同時從餘額扣除，預設 true |

```json
{
  "amount": 80,
  "note": "全聯折抵"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `usage` | PointExpiryUsage |  |
| `expiry` | PointExpiry |  |
| `currentBalance` | number | 點數目前餘額 |

```json
{
  "ok": true,
  "usage": {
    "id": 31,
    "expiryId": 9,
    "pointId": 4,
    "userId": 1,
    "amount": 80,
    "usedAt": "2026-11-15T05:00:00.000Z",
    "historyId": 78,
    "note": "全聯折抵"
  },
  "expiry": {
    "id": 9,
    "pointId": 4,
    "userId": 1,
    "amount": 215,
    "usedAmount": 80,
    "remaining": 135,
    "expiryDate": "2026-12-31",
    "status": "active",
    "daysLeft": 46,
    "note": null,
    "usages": [
      {
        "id": 31,
        "expiryId": 9,
        "pointId": 4,
        "userId": 1,
        "amount": 80,
        "usedAt": "2026-11-15T05:00:00.000Z",
        "historyId": 78,
        "note": "全聯折抵"
      }
    ]
  },
  "currentBalance": 1270
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_AMOUNT` | 數量錯誤 |
| 400 | `USAGE_EXCEEDS_REMAINING` | 超過這批剩餘的點數 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |
| 404 | `EXPIRY_NOT_FOUND` | 找不到此提醒 |

**範例**

```bash
curl -X POST 'https://你的網域/api/points/1/expiries/1/usages' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"amount":80,"note":"全聯折抵"}'
```

### `DELETE /api/points/{id}/expiries/{eid}/usages/{uid}` — 刪除一筆使用紀錄

**認證**：登入 Session

連動建立的 spend 紀錄也會刪除（餘額加回）；提醒若因此還有剩餘會恢復啟用。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 點數 ID |
| `eid` * | path | integer | 到期提醒 ID |
| `uid` * | path | integer | 使用紀錄 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `expiry` | PointExpiry |  |
| `currentBalance` | number | 點數目前餘額 |

```json
{
  "ok": true,
  "expiry": {
    "id": 9,
    "pointId": 4,
    "userId": 1,
    "amount": 215,
    "usedAmount": 0,
    "remaining": 215,
    "expiryDate": "2026-12-31",
    "status": "active",
    "daysLeft": 46,
    "note": null,
    "usages": []
  },
  "currentBalance": 1350
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此點數 |
| 404 | `EXPIRY_NOT_FOUND` | 找不到此提醒 |
| 404 | `USAGE_NOT_FOUND` | 找不到此使用紀錄 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/points/1/expiries/1/usages/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/expiries/alerts` — 所有啟用中的到期提醒

**認證**：登入 Session

跨點數列出，含所屬點數資訊與剩餘天數。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 提醒 ID |
| `pointId` | integer | 點數 ID |
| `amount` | number | 到期數量（原始） |
| `expiryDate` | date | 到期日 |
| `usedAmount` | number | 已使用（各次使用加總） |
| `remaining` | number | 剩餘未使用 = amount − usedAmount |
| `status` | string | active=提醒中；dismissed=已用完（自動）或手動解除（active / dismissed） |
| `daysLeft` | integer | 距到期天數（負數=已過期） |
| `note` | string \| null | 備註 |
| `usages` | PointExpiryUsage[] |  |
| `point` | object |  |

```json
[
  {
    "id": 9,
    "pointId": 4,
    "userId": 1,
    "amount": 215,
    "usedAmount": 80,
    "remaining": 135,
    "expiryDate": "2026-12-31",
    "status": "active",
    "daysLeft": 46,
    "note": null,
    "usages": [
      {
        "id": 31,
        "expiryId": 9,
        "pointId": 4,
        "userId": 1,
        "amount": 80,
        "usedAt": "2026-11-15T05:00:00.000Z",
        "historyId": 78,
        "note": "全聯折抵"
      }
    ],
    "point": {
      "id": 4,
      "name": "全聯福利點",
      "issuer": "全聯",
      "imageUrl": null,
      "color": null,
      "currentBalance": "1350.00"
    }
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/expiries/alerts' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 卡片與支付方式

活動與交易綁定的卡片 / 支付方式（Session）。

### `GET /api/tags/cards` — 列出卡片

**認證**：登入 Session

不含完整卡號（需另呼叫 /pan），包含停用的。**也可用 API 金鑰呼叫**（任何權限）；給外部工具建議改用 `/api/external/lists`，欄位較精簡、支援 304。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 卡片 ID |
| `name` | string | 名稱（同一使用者不可重複） |
| `kind` | string | 類型（credit / debit / bank / other） |
| `issuer` | string \| null | 發卡銀行 |
| `lastFour` | string \| null | 卡號末四碼（由完整卡號自動擷取） |
| `hasPan` | boolean | 是否已儲存加密的完整卡號 |
| `network` | string \| null | 發卡組織（visa / mastercard / jcb / amex / unionpay / other） |
| `tier` | string \| null | 卡片等級代碼，依發卡組織而定，例如 visa：infinite（無限卡）、jcb：eternity（極緻卡）、mastercard：world（世界卡） |
| `tierLabel` | string \| null | 卡片等級名稱 |
| `imageUrl` | string \| null | 卡面圖片路徑 |
| `color` | string \| null | 代表色 |
| `aliases` | string \| null | 別名（換行分隔）；外部回報的卡片名稱符合任一別名也能對應 |
| `note` | string \| null | 備註 |
| `transactionCount` | integer | 此卡的交易筆數（列表時提供） |
| `eventCount` | integer | 綁定此卡的活動數（列表時提供） |
| `perkCount` | integer | 綁定此卡的權益數（列表時提供） |
| `perkOfferCount` | integer | 內建目錄中符合此卡等級、還沒加入的權益數（列表時提供） |
| `tierSuggestion` | TierSuggestion | 從卡片名稱或別名判斷出的等級 |
| `archivedAt` | datetime \| null | 停用時間；null=使用中。停用的卡不會出現在建議、選單與清單 API，紀錄都保留 |
| `statementDay` | integer \| null | 每月結帳日（1-31；大於當月天數時取月底） |
| `dueDay` | integer \| null | 每月繳款日（1-31） |
| `annualFee` | number \| null | 年費（元）；0=免年費、null=未填 |
| `feeMonth` | integer \| null | 幾月收年費（1-12）；null 時以日曆年計算 |
| `feeWaiveAmount` | number \| null | 一年刷滿多少免年費 |
| `feeWaiveCount` | integer \| null | 一年刷滿幾筆免年費（與金額擇一達成） |
| `feeWaiveNote` | string \| null | 其他免年費條件 |

```json
[
  {
    "id": 1,
    "name": "玉山 Pi 卡",
    "kind": "credit",
    "issuer": "玉山銀行",
    "lastFour": "1234",
    "hasPan": true,
    "network": "jcb",
    "tier": "precious",
    "tierLabel": "JCB 晶緻卡",
    "imageUrl": null,
    "color": "hsl(210,70%,55%)",
    "aliases": "Pi卡\n玉山Pi拍錢包信用卡",
    "note": null,
    "transactionCount": 42,
    "eventCount": 3,
    "perkCount": 0,
    "perkOfferCount": 0,
    "tierSuggestion": null
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/tags/cards' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/tags/cards` — 新增卡片

**認證**：登入 Session

可用 multipart/form-data 上傳卡面。

**Request body**（JSON 或 multipart/form-data）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 名稱（必填） |
| `kind` | string | 類型（credit / debit / bank / other） |
| `issuer` | string | 發卡銀行 |
| `pan` | string | 完整卡號 13-19 碼（AES-256-GCM 加密儲存；更新時留空=不變） |
| `removePan` | boolean | true=刪除已儲存的完整卡號 |
| `network` | string | 發卡組織（visa / mastercard / jcb / amex / unionpay / other） |
| `tier` | string | 卡片等級代碼（不屬於該發卡組織時會清空） |
| `aliases` | string | 別名（換行分隔） |
| `note` | string | 備註 |
| `image` | file | 卡面圖片檔（multipart，最大 4MB） |
| `removeImage` | boolean | true=移除圖片 |
| `archived` | boolean | true=停用、false=恢復使用（只用於修改） |
| `statementDay` | integer | 結帳日 1-31 |
| `dueDay` | integer | 繳款日 1-31 |
| `annualFee` | number | 年費 |
| `feeMonth` | integer | 幾月收年費 1-12 |
| `feeWaiveAmount` | number | 刷滿多少免年費 |
| `feeWaiveCount` | integer | 刷滿幾筆免年費 |
| `feeWaiveNote` | string | 其他免年費條件 |

```json
{
  "name": "玉山 Pi 卡",
  "kind": "credit",
  "issuer": "玉山銀行",
  "network": "jcb",
  "pan": "3560 1234 5678 1234",
  "aliases": "Pi卡"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 卡片 ID |
| `name` | string | 名稱（同一使用者不可重複） |
| `kind` | string | 類型（credit / debit / bank / other） |
| `issuer` | string \| null | 發卡銀行 |
| `lastFour` | string \| null | 卡號末四碼（由完整卡號自動擷取） |
| `hasPan` | boolean | 是否已儲存加密的完整卡號 |
| `network` | string \| null | 發卡組織（visa / mastercard / jcb / amex / unionpay / other） |
| `tier` | string \| null | 卡片等級代碼，依發卡組織而定，例如 visa：infinite（無限卡）、jcb：eternity（極緻卡）、mastercard：world（世界卡） |
| `tierLabel` | string \| null | 卡片等級名稱 |
| `imageUrl` | string \| null | 卡面圖片路徑 |
| `color` | string \| null | 代表色 |
| `aliases` | string \| null | 別名（換行分隔）；外部回報的卡片名稱符合任一別名也能對應 |
| `note` | string \| null | 備註 |
| `transactionCount` | integer | 此卡的交易筆數（列表時提供） |
| `eventCount` | integer | 綁定此卡的活動數（列表時提供） |
| `perkCount` | integer | 綁定此卡的權益數（列表時提供） |
| `perkOfferCount` | integer | 內建目錄中符合此卡等級、還沒加入的權益數（列表時提供） |
| `tierSuggestion` | TierSuggestion | 從卡片名稱或別名判斷出的等級 |
| `archivedAt` | datetime \| null | 停用時間；null=使用中。停用的卡不會出現在建議、選單與清單 API，紀錄都保留 |
| `statementDay` | integer \| null | 每月結帳日（1-31；大於當月天數時取月底） |
| `dueDay` | integer \| null | 每月繳款日（1-31） |
| `annualFee` | number \| null | 年費（元）；0=免年費、null=未填 |
| `feeMonth` | integer \| null | 幾月收年費（1-12）；null 時以日曆年計算 |
| `feeWaiveAmount` | number \| null | 一年刷滿多少免年費 |
| `feeWaiveCount` | integer \| null | 一年刷滿幾筆免年費（與金額擇一達成） |
| `feeWaiveNote` | string \| null | 其他免年費條件 |

```json
{
  "id": 1,
  "name": "玉山 Pi 卡",
  "kind": "credit",
  "issuer": "玉山銀行",
  "lastFour": "1234",
  "hasPan": true,
  "network": "jcb",
  "tier": "precious",
  "tierLabel": "JCB 晶緻卡",
  "imageUrl": null,
  "color": "hsl(210,70%,55%)",
  "aliases": "Pi卡\n玉山Pi拍錢包信用卡",
  "note": null,
  "transactionCount": 42,
  "eventCount": 3,
  "perkCount": 0,
  "perkOfferCount": 0,
  "tierSuggestion": null
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `NAME_REQUIRED` | 沒有名稱 |
| 400 | `INVALID_PAN` | 卡號長度錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 409 | `DUPLICATE_NAME` | 名稱重複 |

**範例**

```bash
curl -X POST 'https://你的網域/api/tags/cards' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"玉山 Pi 卡","kind":"credit","issuer":"玉山銀行","network":"jcb","pan":"3560 1234 5678 1234","aliases":"Pi卡"}'
```

### `PUT /api/tags/cards/{id}` — 修改卡片

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 卡片 ID |

**Request body**（JSON 或 multipart/form-data）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 名稱（必填） |
| `kind` | string | 類型（credit / debit / bank / other） |
| `issuer` | string | 發卡銀行 |
| `pan` | string | 完整卡號 13-19 碼（AES-256-GCM 加密儲存；更新時留空=不變） |
| `removePan` | boolean | true=刪除已儲存的完整卡號 |
| `network` | string | 發卡組織（visa / mastercard / jcb / amex / unionpay / other） |
| `tier` | string | 卡片等級代碼（不屬於該發卡組織時會清空） |
| `aliases` | string | 別名（換行分隔） |
| `note` | string | 備註 |
| `image` | file | 卡面圖片檔（multipart，最大 4MB） |
| `removeImage` | boolean | true=移除圖片 |
| `archived` | boolean | true=停用、false=恢復使用（只用於修改） |
| `statementDay` | integer | 結帳日 1-31 |
| `dueDay` | integer | 繳款日 1-31 |
| `annualFee` | number | 年費 |
| `feeMonth` | integer | 幾月收年費 1-12 |
| `feeWaiveAmount` | number | 刷滿多少免年費 |
| `feeWaiveCount` | integer | 刷滿幾筆免年費 |
| `feeWaiveNote` | string | 其他免年費條件 |

```json
{
  "aliases": "Pi卡\n玉山Pi拍錢包信用卡"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 卡片 ID |
| `name` | string | 名稱（同一使用者不可重複） |
| `kind` | string | 類型（credit / debit / bank / other） |
| `issuer` | string \| null | 發卡銀行 |
| `lastFour` | string \| null | 卡號末四碼（由完整卡號自動擷取） |
| `hasPan` | boolean | 是否已儲存加密的完整卡號 |
| `network` | string \| null | 發卡組織（visa / mastercard / jcb / amex / unionpay / other） |
| `tier` | string \| null | 卡片等級代碼，依發卡組織而定，例如 visa：infinite（無限卡）、jcb：eternity（極緻卡）、mastercard：world（世界卡） |
| `tierLabel` | string \| null | 卡片等級名稱 |
| `imageUrl` | string \| null | 卡面圖片路徑 |
| `color` | string \| null | 代表色 |
| `aliases` | string \| null | 別名（換行分隔）；外部回報的卡片名稱符合任一別名也能對應 |
| `note` | string \| null | 備註 |
| `transactionCount` | integer | 此卡的交易筆數（列表時提供） |
| `eventCount` | integer | 綁定此卡的活動數（列表時提供） |
| `perkCount` | integer | 綁定此卡的權益數（列表時提供） |
| `perkOfferCount` | integer | 內建目錄中符合此卡等級、還沒加入的權益數（列表時提供） |
| `tierSuggestion` | TierSuggestion | 從卡片名稱或別名判斷出的等級 |
| `archivedAt` | datetime \| null | 停用時間；null=使用中。停用的卡不會出現在建議、選單與清單 API，紀錄都保留 |
| `statementDay` | integer \| null | 每月結帳日（1-31；大於當月天數時取月底） |
| `dueDay` | integer \| null | 每月繳款日（1-31） |
| `annualFee` | number \| null | 年費（元）；0=免年費、null=未填 |
| `feeMonth` | integer \| null | 幾月收年費（1-12）；null 時以日曆年計算 |
| `feeWaiveAmount` | number \| null | 一年刷滿多少免年費 |
| `feeWaiveCount` | integer \| null | 一年刷滿幾筆免年費（與金額擇一達成） |
| `feeWaiveNote` | string \| null | 其他免年費條件 |

```json
{
  "id": 1,
  "name": "玉山 Pi 卡",
  "kind": "credit",
  "issuer": "玉山銀行",
  "lastFour": "1234",
  "hasPan": true,
  "network": "jcb",
  "tier": "precious",
  "tierLabel": "JCB 晶緻卡",
  "imageUrl": null,
  "color": "hsl(210,70%,55%)",
  "aliases": "Pi卡\n玉山Pi拍錢包信用卡",
  "note": null,
  "transactionCount": 42,
  "eventCount": 3,
  "perkCount": 0,
  "perkOfferCount": 0,
  "tierSuggestion": null
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_PAN` | 卡號長度錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此卡片 |
| 409 | `DUPLICATE_NAME` | 名稱重複 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/tags/cards/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"aliases":"Pi卡\n玉山Pi拍錢包信用卡"}'
```

### `DELETE /api/tags/cards/{id}` — 刪除卡片

**認證**：登入 Session

⚠️ 會一併刪除此卡的所有交易紀錄，並從活動綁定中移除。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 卡片 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此卡片 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/tags/cards/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/tags/cards/{id}/pan` — 取得完整卡號（解密）

**認證**：登入 Session

供「複製卡號」使用，不會出現在一般列表。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 卡片 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `pan` | string | 完整卡號數字 |

```json
{
  "pan": "3560123456781234"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此卡片 |
| 404 | `NO_PAN_STORED` | 尚未儲存完整卡號 |

**範例**

```bash
curl -X GET 'https://你的網域/api/tags/cards/1/pan' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/tags/payment-methods` — 列出支付方式

**認證**：登入 Session

包含停用的。**也可用 API 金鑰呼叫**（任何權限）。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 支付方式 ID |
| `name` | string | 名稱（同一使用者不可重複） |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `aliases` | string \| null | 別名（換行分隔） |
| `note` | string \| null | 備註 |
| `archivedAt` | datetime \| null | 停用時間；null=使用中 |
| `transactionCount` | integer | 使用此支付方式的交易筆數（列表時提供） |
| `eventCount` | integer | 綁定此支付方式的活動數（列表時提供） |

```json
[
  {
    "id": 3,
    "name": "LINE Pay",
    "imageUrl": null,
    "color": "hsl(140,70%,55%)",
    "aliases": "LINEPAY",
    "note": null,
    "transactionCount": 18,
    "eventCount": 2
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/tags/payment-methods' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/tags/payment-methods` — 新增支付方式

**認證**：登入 Session

**Request body**（JSON 或 multipart/form-data）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 名稱（必填） |
| `aliases` | string | 別名（換行分隔） |
| `note` | string | 備註 |
| `image` | file | 圖片檔（multipart，最大 4MB） |
| `removeImage` | boolean | true=移除圖片 |
| `archived` | boolean | true=停用、false=恢復使用（只用於修改） |

```json
{
  "name": "LINE Pay",
  "aliases": "LINEPAY"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 支付方式 ID |
| `name` | string | 名稱（同一使用者不可重複） |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `aliases` | string \| null | 別名（換行分隔） |
| `note` | string \| null | 備註 |
| `archivedAt` | datetime \| null | 停用時間；null=使用中 |
| `transactionCount` | integer | 使用此支付方式的交易筆數（列表時提供） |
| `eventCount` | integer | 綁定此支付方式的活動數（列表時提供） |

```json
{
  "id": 3,
  "name": "LINE Pay",
  "imageUrl": null,
  "color": "hsl(140,70%,55%)",
  "aliases": "LINEPAY",
  "note": null,
  "transactionCount": 18,
  "eventCount": 2
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `NAME_REQUIRED` | 沒有名稱 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 409 | `DUPLICATE_NAME` | 名稱重複 |

**範例**

```bash
curl -X POST 'https://你的網域/api/tags/payment-methods' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"LINE Pay","aliases":"LINEPAY"}'
```

### `PUT /api/tags/payment-methods/{id}` — 修改支付方式

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 支付方式 ID |

**Request body**（JSON 或 multipart/form-data）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 名稱（必填） |
| `aliases` | string | 別名（換行分隔） |
| `note` | string | 備註 |
| `image` | file | 圖片檔（multipart，最大 4MB） |
| `removeImage` | boolean | true=移除圖片 |
| `archived` | boolean | true=停用、false=恢復使用（只用於修改） |

```json
{
  "name": "LINE Pay Money"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 支付方式 ID |
| `name` | string | 名稱（同一使用者不可重複） |
| `imageUrl` | string \| null | 圖片路徑 |
| `color` | string \| null | 代表色 |
| `aliases` | string \| null | 別名（換行分隔） |
| `note` | string \| null | 備註 |
| `archivedAt` | datetime \| null | 停用時間；null=使用中 |
| `transactionCount` | integer | 使用此支付方式的交易筆數（列表時提供） |
| `eventCount` | integer | 綁定此支付方式的活動數（列表時提供） |

```json
{
  "id": 3,
  "name": "LINE Pay",
  "imageUrl": null,
  "color": "hsl(140,70%,55%)",
  "aliases": "LINEPAY",
  "note": null,
  "transactionCount": 18,
  "eventCount": 2
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此支付方式 |
| 409 | `DUPLICATE_NAME` | 名稱重複 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/tags/payment-methods/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"LINE Pay Money"}'
```

### `DELETE /api/tags/payment-methods/{id}` — 刪除支付方式

**認證**：登入 Session

使用此支付方式的交易會改為「未使用電子支付」。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 支付方式 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此支付方式 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/tags/payment-methods/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/tags/cards/review` — 卡片健檢

**認證**：登入 Session

近 12 個月每張使用中的信用卡 / 簽帳卡：消費、回饋、權益價值、年費進度、帳單與淨賺。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `from` | date | 統計起日 |
| `to` | date | 統計迄日 |
| `totals` | object |  |
| `cards` | object[] |  |

```json
{
  "generatedAt": "2026-11-15T05:00:00.000Z",
  "from": "2025-11-16",
  "to": "2026-11-15",
  "totals": {
    "spend": 120000,
    "rewards": 3600,
    "perkValue": 2000,
    "fees": 0,
    "net": 5600
  },
  "cards": [
    {
      "card": {
        "id": 1,
        "name": "玉山 Pi 卡",
        "issuer": "玉山銀行",
        "color": "hsl(210,70%,55%)",
        "imageUrl": null,
        "network": "jcb",
        "tierLabel": "JCB 晶緻卡",
        "lastFour": "1234"
      },
      "spend": 120000,
      "transactionCount": 88,
      "lastUsedAt": "2026-11-15T05:05:00.000Z",
      "rewards": 3600,
      "rewardRate": 3,
      "topEvents": [
        {
          "title": "玉山 Pi 卡 LINE Pay 5%",
          "value": 3000
        }
      ],
      "perkCount": 2,
      "perkUses": 2,
      "perkValue": 2000,
      "perksWithoutValue": 0,
      "billing": {
        "nextClose": "2026-12-05",
        "daysToClose": 20,
        "due": "2026-11-20",
        "daysToDue": 5,
        "closed": true,
        "amount": 9800,
        "openAmount": 4200
      },
      "fee": {
        "fee": 3000,
        "state": "met",
        "payable": 0,
        "periodStart": "2026-03-01",
        "periodEnd": "2027-02-28",
        "chargeMonth": "2027-03",
        "daysLeft": 105,
        "needAmount": 60000,
        "needCount": 12,
        "spent": 84000,
        "count": 61,
        "remainingAmount": 0,
        "remainingCount": 0,
        "note": null
      },
      "net": 5600,
      "advice": "good"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/tags/cards/review' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/tags/cards/tier-suggestion` — 從名稱判斷卡片等級

**認證**：登入 Session

例如「LINE Pay VISA 無限卡」→ VISA 無限卡。判斷不出來時為 null。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `name` | query | string | 卡片名稱 |
| `aliases` | query | string | 別名 |
| `network` | query | string | 已選的發卡組織；帶入時只在該組織內判斷 |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `suggestion` | TierSuggestion | 從卡片名稱或別名判斷出的等級 |

```json
{
  "suggestion": {
    "network": "visa",
    "tier": "infinite",
    "label": "VISA 無限卡"
  }
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/tags/cards/tier-suggestion' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 卡片權益

卡片等級帶出的權益：開搶時間、剩餘次數、使用期限（Session）。

### `GET /api/perks` — 列出權益與開搶時間

**認證**：登入 Session

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `generatedAt` | datetime | 產生時間 |
| `openings` | PerkOpening[] |  |
| `awaitingResult` | PerkOpening[] |  |
| `pending` | PerkClaim[] |  |
| `perks` | Perk[] |  |

```json
{
  "generatedAt": "2027-01-05T00:00:00.000Z",
  "openings": [
    {
      "openAt": "2027-02-01T02:30:00.000Z",
      "perks": [
        {
          "id": 7,
          "title": "星巴克大杯指定飲品半價",
          "quota": "4,000 次/檔",
          "prep": "先註冊並綁定這張卡"
        }
      ]
    }
  ],
  "awaitingResult": [],
  "pending": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null,
      "perkId": 7,
      "daysLeft": 26,
      "perk": {
        "id": 7,
        "title": "星巴克大杯指定飲品半價",
        "quota": "4,000 次/檔",
        "prep": "先註冊並綁定這張卡"
      }
    }
  ],
  "perks": [
    {
      "id": 7,
      "externalRef": "jcb-eternity-2027:starbucks@2",
      "title": "星巴克大杯指定飲品半價",
      "category": "dining",
      "categoryLabel": "餐飲",
      "provider": "network",
      "cards": [
        {
          "id": 2,
          "name": "LINE Pay JCB 極緻卡",
          "issuer": "中國信託",
          "color": "hsl(210, 70%, 55%)",
          "imageUrl": null,
          "network": "jcb",
          "tierLabel": "JCB 極緻卡"
        }
      ],
      "detail": null,
      "threshold": "無",
      "quota": "4,000 次/檔",
      "prep": "先註冊並綁定這張卡",
      "openRule": {
        "days": [
          1,
          11,
          21
        ],
        "time": "10:30",
        "from": "2027-01-11",
        "dates": [
          "2027-01-04T10:30"
        ]
      },
      "openText": "每月 1、11、21 日 10:30 開放",
      "nextOpenAt": "2027-02-01T02:30:00.000Z",
      "limits": [
        {
          "count": 1,
          "per": "month"
        },
        {
          "count": 3,
          "per": "year"
        }
      ],
      "limitText": "每月 1 次、每年 3 次",
      "usage": [
        {
          "per": "month",
          "count": 1,
          "used": 1,
          "remaining": 0
        },
        {
          "per": "year",
          "count": 3,
          "used": 1,
          "remaining": 2
        }
      ],
      "exhausted": true,
      "spendRule": null,
      "spendText": null,
      "useByRule": "month_end",
      "startDate": "2027-01-01",
      "endDate": "2027-12-31",
      "phase": "active",
      "remind": true,
      "remindMinutes": 10,
      "bookUrl": null,
      "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
      "sourceKind": "official",
      "verifiedAt": "2026-12-31",
      "keywords": "星巴克",
      "note": null,
      "claims": [
        {
          "id": 3,
          "status": "claimed",
          "openAt": "2027-01-04T02:30:00.000Z",
          "quantity": 1,
          "claimedAt": "2027-01-04T02:30:00.000Z",
          "usedAt": null,
          "useBy": "2027-01-31",
          "note": null
        }
      ]
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/perks' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/perks` — 新增權益

**認證**：登入 Session

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 名稱（新增時必填） |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `detail` | string | 說明 |
| `threshold` | string | 使用條件 |
| `quota` | string | 名額 |
| `prep` | string | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `limits` | object[] |  |
| `spendRule` | object[] |  |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘（1-10080） |
| `bookUrl` | string | 登錄 / 預約網址 |
| `sourceUrl` | string | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string | 商家關鍵字（換行或逗號分隔） |
| `note` | string | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元 |
| `cardIds` | integer[] |  |

```json
{
  "title": "機場貴賓室免費",
  "cardIds": [
    1,
    2
  ],
  "category": "lounge",
  "provider": "bank",
  "limits": [
    {
      "count": 4,
      "per": "year"
    }
  ],
  "spendRule": [
    {
      "months": 1,
      "amount": 20000
    },
    {
      "months": 3,
      "amount": 100000
    }
  ],
  "startDate": "2027-01-01",
  "endDate": "2027-12-31"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TITLE_REQUIRED` | 缺少名稱 |
| 400 | `INVALID_OPEN_RULE` | 開放時間格式錯誤 |
| 400 | `INVALID_LIMITS` | 次數限制錯誤 |
| 400 | `INVALID_SPEND_RULE` | 消費門檻錯誤 |
| 400 | `INVALID_PERIOD` | 結束日早於開始日 |
| 400 | `INVALID_CARD` | 找不到指定的卡片 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/perks' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"title":"機場貴賓室免費","cardIds":[1,2],"category":"lounge","provider":"bank","limits":[{"count":4,"per":"year"}],"spendRule":[{"months":1,"amount":20000},{"months":3,"amount":100000}],"startDate":"2027-01-01","endDate":"2027-12-31"}'
```

### `GET /api/perks/catalog` — 內建權益目錄

**認證**：登入 Session

只列出符合使用者卡片等級的權益；`tierSuggestions` 是名稱看得出等級、但還沒設定的卡片。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `packs` | object[] |  |
| `tierSuggestions` | object[] |  |

```json
{
  "packs": [
    {
      "key": "jcb-eternity-2027@2",
      "title": "JCB 極緻卡 2027 權益",
      "shared": false,
      "cards": [
        {
          "id": 2,
          "name": "LINE Pay JCB 極緻卡"
        }
      ],
      "items": [
        {
          "externalRef": "jcb-eternity-2027:starbucks@2",
          "title": "星巴克大杯指定飲品半價",
          "openText": "每月 1、11、21 日 10:30 開放",
          "added": false
        }
      ]
    }
  ],
  "tierSuggestions": []
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/perks/catalog' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/perks/catalog` — 從目錄加入權益

**認證**：登入 Session

已加入過的不會重複新增，也不會覆蓋你改過的內容。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `refs` * | string[] |  |

```json
{
  "refs": [
    "jcb-eternity-2027:starbucks@2"
  ]
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `added` | integer | 新增數 |

```json
{
  "added": 1
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `REFS_REQUIRED` | 沒有選擇任何權益 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/perks/catalog' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"refs":["jcb-eternity-2027:starbucks@2"]}'
```

### `POST /api/perks/import` — 匯入權益（貼上 JSON）

**認證**：登入 Session

規則與 `/api/ingest/perks` 相同。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `perks` * | object[] |  |

```json
{
  "perks": [
    {
      "externalRef": "jcb-2027:feb-dining",
      "title": "極緻名席：2 月餐廳",
      "category": "dining",
      "cards": [
        "LINE Pay JCB 極緻卡"
      ],
      "openRule": {
        "dates": [
          "2027-02-03T11:00"
        ]
      },
      "quota": "30 組/月",
      "sourceKind": "official",
      "verifiedAt": "2027-01-29"
    }
  ]
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `created` | integer | 新增數 |
| `updated` | integer | 更新數 |
| `errors` | integer | 失敗數 |
| `results` | object[] |  |

```json
{
  "created": 1,
  "updated": 0,
  "errors": 0,
  "results": [
    {
      "index": 0,
      "status": "created",
      "id": 31,
      "externalRef": "jcb-2027:feb-dining",
      "title": "極緻名席：2 月餐廳"
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `PERKS_REQUIRED` | body 格式錯誤 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 413 | `BATCH_TOO_LARGE` | 單次最多 200 項 |

**範例**

```bash
curl -X POST 'https://你的網域/api/perks/import' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"perks":[{"externalRef":"jcb-2027:feb-dining","title":"極緻名席：2 月餐廳","category":"dining","cards":["LINE Pay JCB 極緻卡"],"openRule":{"dates":["2027-02-03T11:00"]},"quota":"30 組/月","sourceKind":"official","verifiedAt":"2027-01-29"}]}'
```

### `GET /api/perks/brief` — 現況文字摘要

**認證**：登入 Session

可直接貼給 AI 助理的現況說明，附上匯入格式。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `text` | string | 摘要 |

```json
{
  "text": "我的卡片權益現況（MyCashback，2027-01-05（二）08:00）\n…"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/perks/brief' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/perks/calendar` — 取得行事曆訂閱網址

**認證**：登入 Session

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `url` | string \| null | 訂閱網址；尚未啟用時為 null |

```json
{
  "url": "https://example.com/api/calendar/perks/3f2a….ics"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/perks/calendar' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/perks/calendar` — 啟用或更換行事曆網址

**認證**：登入 Session

每次呼叫都會產生新網址，舊網址立即失效。

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `url` | string | 訂閱網址 |

```json
{
  "url": "https://example.com/api/calendar/perks/3f2a….ics"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/perks/calendar' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{}'
```

### `DELETE /api/perks/calendar` — 停用行事曆訂閱

**認證**：登入 Session

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/perks/calendar' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/calendar/perks/{token}.ics` — 行事曆訂閱內容（iCalendar）

**認證**：公開

給 Google 日曆、iPhone 行事曆訂閱。網址中的隨機代碼就是憑證，請勿公開。內容為往後 90 天的開搶時間與使用期限。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `token` * | path | string | 訂閱代碼 |

**回應 200**

```json
BEGIN:VCALENDAR…
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 404 | `NOT_FOUND` | 網址無效或已停用 |

**範例**

```bash
curl -X GET 'https://你的網域/api/calendar/perks/1.ics'
```

### `GET /api/perks/{id}` — 取得單一權益

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 權益 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此權益 |

**範例**

```bash
curl -X GET 'https://你的網域/api/perks/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `PUT /api/perks/{id}` — 修改權益

**認證**：登入 Session

只更新有帶的欄位。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 權益 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `title` | string | 名稱（新增時必填） |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `detail` | string | 說明 |
| `threshold` | string | 使用條件 |
| `quota` | string | 名額 |
| `prep` | string | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `limits` | object[] |  |
| `spendRule` | object[] |  |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘（1-10080） |
| `bookUrl` | string | 登錄 / 預約網址 |
| `sourceUrl` | string | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string | 商家關鍵字（換行或逗號分隔） |
| `note` | string | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元 |
| `cardIds` | integer[] |  |

```json
{
  "remind": true,
  "remindMinutes": 30
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TITLE_REQUIRED` | 缺少名稱 |
| 400 | `INVALID_OPEN_RULE` | 開放時間格式錯誤 |
| 400 | `INVALID_LIMITS` | 次數限制錯誤 |
| 400 | `INVALID_SPEND_RULE` | 消費門檻錯誤 |
| 400 | `INVALID_PERIOD` | 結束日早於開始日 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此權益 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/perks/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"remind":true,"remindMinutes":30}'
```

### `DELETE /api/perks/{id}` — 刪除權益

**認證**：登入 Session

同時刪除使用紀錄。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 權益 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此權益 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/perks/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/perks/{id}/claims` — 記錄搶到 / 使用

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 權益 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `status` | string | claimed=搶到還沒用、used=已使用（兩者會佔次數）、missed=沒搶到、skipped=這次不搶（claimed / used / missed / skipped） |
| `openAt` | datetime | 對應哪一次開放（ISO 8601）；同一次開放再送一次會改寫結果 |
| `claimedAt` | datetime | 取得時間（預設開放時間，否則現在） |
| `quantity` | integer | 次數（預設 1） |
| `useBy` | date \| null | 使用期限；省略時依 useByRule 計算 |
| `note` | string \| null | 備註 |

```json
{
  "status": "claimed",
  "openAt": "2027-01-04T10:30:00+08:00"
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `INVALID_OPEN_AT` | 這個時間沒有開放 |
| 400 | `NOT_OPEN_YET` | 還沒開放，只能先標記 skipped |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此權益 |

**範例**

```bash
curl -X POST 'https://你的網域/api/perks/1/claims' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"status":"claimed","openAt":"2027-01-04T10:30:00+08:00"}'
```

### `PUT /api/perks/{id}/claims/{cid}` — 修改紀錄

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 權益 ID |
| `cid` * | path | integer | 紀錄 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `status` | string | claimed=搶到還沒用、used=已使用（兩者會佔次數）、missed=沒搶到、skipped=這次不搶（claimed / used / missed / skipped） |
| `claimedAt` | datetime | 取得時間（預設開放時間，否則現在） |
| `quantity` | integer | 次數（預設 1） |
| `useBy` | date \| null | 使用期限；省略時依 useByRule 計算 |
| `note` | string \| null | 備註 |
| `usedAt` | datetime \| null | 使用時間 |

```json
{
  "status": "used"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `CLAIM_NOT_FOUND` | 找不到此紀錄 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/perks/1/claims/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"status":"used"}'
```

### `DELETE /api/perks/{id}/claims/{cid}` — 刪除紀錄

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | 權益 ID |
| `cid` * | path | integer | 紀錄 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 權益 ID |
| `externalRef` | string \| null | 外部識別碼；重複匯入時用來更新同一筆 |
| `title` | string | 名稱 |
| `category` | string | 分類（lounge / transfer / travel / hotel / dining / shopping / parking / insurance / other） |
| `categoryLabel` | string | 分類名稱 |
| `provider` | string | network=發卡組織、bank=發卡銀行（network / bank） |
| `cards` | object[] |  |
| `detail` | string \| null | 說明 |
| `threshold` | string \| null | 使用條件 |
| `quota` | string \| null | 名額 |
| `prep` | string \| null | 事前準備 |
| `openRule` | PerkOpenRule | 開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用 |
| `openText` | string \| null | 開放時間說明 |
| `nextOpenAt` | datetime \| null | 下一次還搶得到的開放時間 |
| `limits` | object[] |  |
| `limitText` | string \| null | 次數說明 |
| `usage` | object[] |  |
| `exhausted` | boolean | 目前週期的次數是否已用完 |
| `spendRule` | object[] |  |
| `spendText` | string \| null | 消費門檻說明 |
| `spend` | object \| null | 依交易紀錄估算；卡片有設結帳日時以帳單月份計算 |
| `useByRule` | string \| null | month_end=搶到後當月底前要用完（month_end） |
| `startDate` | date \| null | 開始日 |
| `endDate` | date \| null | 結束日 |
| `phase` | string | 狀態（upcoming / active / ended） |
| `remind` | boolean | 開搶前是否推播 |
| `remindMinutes` | integer | 提前幾分鐘推播 |
| `bookUrl` | string \| null | 登錄 / 預約網址 |
| `sourceUrl` | string \| null | 資料來源 |
| `sourceKind` | string \| null | official=官網、media=媒體資料未經官網確認（official / media） |
| `verifiedAt` | date \| null | 內容查核日 |
| `keywords` | string \| null | 商家關鍵字（換行分隔） |
| `note` | string \| null | 備註 |
| `valuePerUse` | number \| null | 每用一次約值多少元，用於卡片健檢 |
| `claims` | PerkClaim[] |  |

```json
{
  "id": 7,
  "externalRef": "jcb-eternity-2027:starbucks@2",
  "title": "星巴克大杯指定飲品半價",
  "category": "dining",
  "categoryLabel": "餐飲",
  "provider": "network",
  "cards": [
    {
      "id": 2,
      "name": "LINE Pay JCB 極緻卡",
      "issuer": "中國信託",
      "color": "hsl(210, 70%, 55%)",
      "imageUrl": null,
      "network": "jcb",
      "tierLabel": "JCB 極緻卡"
    }
  ],
  "detail": null,
  "threshold": "無",
  "quota": "4,000 次/檔",
  "prep": "先註冊並綁定這張卡",
  "openRule": {
    "days": [
      1,
      11,
      21
    ],
    "time": "10:30",
    "from": "2027-01-11",
    "dates": [
      "2027-01-04T10:30"
    ]
  },
  "openText": "每月 1、11、21 日 10:30 開放",
  "nextOpenAt": "2027-02-01T02:30:00.000Z",
  "limits": [
    {
      "count": 1,
      "per": "month"
    },
    {
      "count": 3,
      "per": "year"
    }
  ],
  "limitText": "每月 1 次、每年 3 次",
  "usage": [
    {
      "per": "month",
      "count": 1,
      "used": 1,
      "remaining": 0
    },
    {
      "per": "year",
      "count": 3,
      "used": 1,
      "remaining": 2
    }
  ],
  "exhausted": true,
  "spendRule": null,
  "spendText": null,
  "useByRule": "month_end",
  "startDate": "2027-01-01",
  "endDate": "2027-12-31",
  "phase": "active",
  "remind": true,
  "remindMinutes": 10,
  "bookUrl": null,
  "sourceUrl": "https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/",
  "sourceKind": "official",
  "verifiedAt": "2026-12-31",
  "keywords": "星巴克",
  "note": null,
  "claims": [
    {
      "id": 3,
      "status": "claimed",
      "openAt": "2027-01-04T02:30:00.000Z",
      "quantity": 1,
      "claimedAt": "2027-01-04T02:30:00.000Z",
      "usedAt": null,
      "useBy": "2027-01-31",
      "note": null
    }
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `CLAIM_NOT_FOUND` | 找不到此紀錄 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/perks/1/claims/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## AI

Gemini 解析與搜尋（Session）。

### `GET /api/ai/models` — 可用的 Gemini 模型

**認證**：登入 Session

依目前金鑰向 Google 查詢（快取 1 小時）；失敗時回傳保底清單並標記 fallback。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `models` | object[] |  |
| `default` | string | 預設模型 |
| `fallback` | boolean | 是否為保底清單 |
| `cached` | boolean | 是否命中快取 |

```json
{
  "models": [
    {
      "name": "gemini-3.5-flash",
      "displayName": "Gemini 3.5 Flash",
      "description": "新世代均衡"
    }
  ],
  "default": "gemini-3.5-flash"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/ai/models' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/ai/parse-event` — AI 解析活動原文

**認證**：登入 Session

貼上銀行活動說明，回傳可直接帶入新增表單的欄位（cardNames / paymentMethodNames 為文字，前端再比對成 ID）。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `text` * | string | 活動原文（最多 8000 字） |
| `model` | string | （選填）模型 ID |

```json
{
  "text": "玉山 Pi 卡 10/1-12/31 綁定 LINE Pay 單筆滿 200 享 5% 回饋，每月上限 300 元，需登錄"
}
```

**回應 200**

```json
{
  "title": "玉山 Pi 卡 LINE Pay 5%",
  "startDate": "2026-10-01",
  "endDate": "2026-12-31",
  "cashbackPercent": 5,
  "maxReward": 300,
  "minimumSpend": 200,
  "cycleType": "monthly",
  "cycleAnchorDay": 1,
  "cardNames": [
    "玉山 Pi 卡"
  ],
  "paymentMethodNames": [
    "LINE Pay"
  ],
  "requiresRegistration": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TEXT_REQUIRED` | 沒有文字 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 413 | `TEXT_TOO_LONG` | 超過 8000 字 |
| 502 | `AI_PARSE_FAILED` | AI 回傳非 JSON |
| 503 | `GEMINI_NOT_CONFIGURED` | 尚未設定 Gemini 金鑰 |

**範例**

```bash
curl -X POST 'https://你的網域/api/ai/parse-event' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"text":"玉山 Pi 卡 10/1-12/31 綁定 LINE Pay 單筆滿 200 享 5% 回饋，每月上限 300 元，需登錄"}'
```

### `POST /api/ai/parse-merchants` — AI 整理商家關鍵字

**認證**：登入 Session

把商家清單或活動說明整理成精簡關鍵字陣列（商家限定 / 排除商家使用）。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `text` * | string | 文字（最多 4000 字） |
| `model` | string | （選填）模型 ID |

```json
{
  "text": "適用：全家便利商店（信義店）、7-ELEVEN、萊爾富"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `keywords` | string[] |  |

```json
{
  "keywords": [
    "全家",
    "7-ELEVEN",
    "萊爾富"
  ]
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TEXT_REQUIRED` | 沒有文字 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 413 | `TEXT_TOO_LONG` | 超過 4000 字 |
| 502 | `AI_PARSE_FAILED` | AI 回傳非 JSON |
| 503 | `GEMINI_NOT_CONFIGURED` | 尚未設定 Gemini 金鑰 |

**範例**

```bash
curl -X POST 'https://你的網域/api/ai/parse-merchants' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"text":"適用：全家便利商店（信義店）、7-ELEVEN、萊爾富"}'
```

### `POST /api/ai/search-rewards` — AI 回饋搜尋

**認證**：登入 Session

用自然語言問「哪張卡最適合 OO」，AI 依已記錄的進行中活動推薦（結果快取 30 分鐘）。精確金額試算請改用「刷哪張」API。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `query` * | string | 查詢（最多 100 字） |
| `web` | boolean | 允許聯網補充（較慢） |
| `model` | string | （選填）模型 ID |

```json
{
  "query": "外送",
  "web": false
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `summary` | string | 摘要 |
| `noData` | boolean | 沒有相關方案 |
| `recommendations` | object[] |  |
| `refs` | object[] |  |
| `cached` | boolean | 命中快取 |

```json
{
  "summary": "外送推薦 CUBE 卡",
  "noData": false,
  "recommendations": [
    {
      "title": "CUBE + LINE Pay",
      "rewardText": "3%",
      "reason": "…",
      "eventIds": [
        7
      ],
      "cautions": [
        "每月上限 500"
      ],
      "checkUrl": null
    }
  ],
  "refs": [
    {
      "id": 7,
      "title": "CUBE LINE Pay 3%",
      "sourceUrl": null
    }
  ],
  "cached": false
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `QUERY_REQUIRED` | 沒有查詢 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 413 | `QUERY_TOO_LONG` | 超過 100 字 |
| 502 | `AI_SEARCH_FAILED` | AI 回傳非 JSON |
| 503 | `GEMINI_NOT_CONFIGURED` | 尚未設定 Gemini 金鑰 |

**範例**

```bash
curl -X POST 'https://你的網域/api/ai/search-rewards' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"query":"外送","web":false}'
```

### `GET /api/ai/keys` — 列出 Gemini 金鑰

**認證**：登入 Session

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 金鑰 ID |
| `name` | string | 名稱 |
| `keyMask` | string | 遮罩後的金鑰 |
| `isActive` | boolean | 是否為使用中的金鑰 |
| `createdAt` | datetime | 建立時間 |

```json
[
  {
    "id": 1,
    "name": "個人 Gemini",
    "keyMask": "AIza…k9Qw",
    "isActive": true,
    "createdAt": "2026-10-01T00:00:00.000Z"
  }
]
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/ai/keys' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `POST /api/ai/keys` — 新增 Gemini 金鑰

**認證**：登入 Session

以 AES-256-GCM 加密儲存。第一把或 makeActive=true 時設為使用中。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` * | string | 名稱 |
| `key` * | string | Gemini API Key |
| `makeActive` | boolean | 設為使用中 |

```json
{
  "name": "個人 Gemini",
  "key": "AIza...",
  "makeActive": true
}
```

**回應 201**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 金鑰 ID |
| `name` | string | 名稱 |
| `keyMask` | string | 遮罩後的金鑰 |
| `isActive` | boolean | 是否為使用中的金鑰 |
| `createdAt` | datetime | 建立時間 |

```json
{
  "id": 1,
  "name": "個人 Gemini",
  "keyMask": "AIza…k9Qw",
  "isActive": true,
  "createdAt": "2026-11-15T00:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `NAME_REQUIRED` | 沒有名稱 |
| 400 | `KEY_REQUIRED` | 沒有金鑰 |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/ai/keys' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"個人 Gemini","key":"AIza...","makeActive":true}'
```

### `PUT /api/ai/keys/{id}` — 改名 / 設為使用中

**認證**：登入 Session

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | AI 金鑰 ID |

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `name` | string | 新名稱 |
| `isActive` | boolean | true=設為使用中 |

```json
{
  "isActive": true
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 金鑰 ID |
| `name` | string | 名稱 |
| `keyMask` | string | 遮罩後的金鑰 |
| `isActive` | boolean | 是否為使用中的金鑰 |
| `createdAt` | datetime | 建立時間 |

```json
{
  "id": 1,
  "name": "個人 Gemini",
  "keyMask": "AIza…k9Qw",
  "isActive": true,
  "createdAt": "2026-11-15T00:00:00.000Z"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此金鑰 |

**範例**

```bash
curl -X PUT 'https://你的網域/api/ai/keys/1' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"isActive":true}'
```

### `DELETE /api/ai/keys/{id}` — 刪除 Gemini 金鑰

**認證**：登入 Session

刪掉使用中的金鑰時，自動改用下一把。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `id` * | path | integer | AI 金鑰 ID |

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |
| 404 | `NOT_FOUND` | 找不到此金鑰 |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/ai/keys/1' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 匯出

下載自己的資料（Session）。

### `GET /api/export/transactions.csv` — 匯出交易 CSV

**認證**：登入 Session

篩選條件同交易列表，最多 50,000 筆；UTF-8（含 BOM），附每筆估計回饋與適用活動。

**參數**

| 名稱 | 位置 | 型別 | 說明 |
| --- | --- | --- | --- |
| `q` | query | string | 關鍵字（比對備註、卡片名稱、支付方式名稱） |
| `cardId` | query | integer | 卡片 ID |
| `paymentMethodId` | query | string | 支付方式 ID；none=未使用電子支付 |
| `from` | query | datetime | 交易時間起（ISO 8601，含） |
| `to` | query | datetime | 交易時間迄（ISO 8601，含） |
| `minAmount` | query | number | 金額下限 |
| `maxAmount` | query | number | 金額上限 |
| `source` | query | string | 來源（api / manual） |

**回應 200**

```json
時間,卡片,末四碼,支付方式,金額,…
2026-11-15 13:05,玉山 Pi 卡,1234,LINE Pay,1280,…
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/export/transactions.csv' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

### `GET /api/export/backup.json` — 匯出完整備份

**認證**：登入 Session

卡片、支付方式、活動、交易、入帳、點數與權益。不含完整卡號、API 金鑰與 Gemini 金鑰。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `app` | string | MyCashback |
| `format` | integer | 格式版本 |
| `exportedAt` | datetime | 匯出時間 |
| `cards` | object[] |  |
| `paymentMethods` | object[] |  |
| `events` | object[] |  |
| `transactions` | object[] |  |
| `receipts` | object[] |  |
| `points` | object[] |  |
| `perks` | object[] |  |

```json
{
  "app": "MyCashback",
  "format": 1,
  "exportedAt": "2026-11-15T05:00:00.000Z",
  "cards": [],
  "paymentMethods": [],
  "events": [],
  "transactions": [],
  "receipts": [],
  "points": [],
  "perks": []
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/api/export/backup.json' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 推播

FCM 裝置註冊（Session）。

### `POST /api/fcm/token` — 註冊裝置推播 Token

**認證**：登入 Session

前端取得 FCM token 後呼叫；同一 token 重送會更新擁有者與裝置資訊。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `token` * | string | FCM registration token |
| `deviceInfo` | string | 裝置描述 |

```json
{
  "token": "fcm-token…",
  "deviceInfo": "iPhone Safari"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `created` | boolean | 是否為新 token |

```json
{
  "ok": true,
  "created": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TOKEN_REQUIRED` | 沒有 token |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X POST 'https://你的網域/api/fcm/token' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"token":"fcm-token…","deviceInfo":"iPhone Safari"}'
```

### `DELETE /api/fcm/token` — 移除裝置推播 Token

**認證**：登入 Session

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `token` * | string | FCM registration token |

```json
{
  "token": "fcm-token…"
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `TOKEN_REQUIRED` | 沒有 token |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X DELETE 'https://你的網域/api/fcm/token' \
  -H 'Cookie: session=<登入後的 session cookie>' \
  -H 'Content-Type: application/json' \
  -d '{"token":"fcm-token…"}'
```

## 登入

Firebase 登入與 Session。

### `POST /auth/sessionLogin` — 以 Firebase ID Token 換取 Session Cookie

**認證**：公開

前端用 Firebase Web SDK 登入後，把 5 分鐘內取得的 ID Token 傳來，伺服器回寫 HttpOnly `session` Cookie（預設 5 天）。之後所有 Session 類 API 都靠這個 Cookie 認證。

**Request body**（JSON）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `idToken` * | string | Firebase ID Token |

```json
{
  "idToken": "eyJhbGciOiJSUzI1NiIs..."
}
```

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 400 | `MISSING_ID_TOKEN` | 沒有帶 idToken |
| 401 | `INVALID_ID_TOKEN` | Token 無效 |
| 401 | `RECENT_LOGIN_REQUIRED` | Token 超過 5 分鐘，請重新登入 |
| 500 | `FIREBASE_NOT_CONFIGURED` | 伺服器未設定 Firebase |

**範例**

```bash
curl -X POST 'https://你的網域/auth/sessionLogin' \
  -H 'Content-Type: application/json' \
  -d '{"idToken":"eyJhbGciOiJSUzI1NiIs..."}'
```

### `POST /auth/logout` — 登出

**認證**：公開

清除 Session Cookie 並撤銷 Firebase refresh token。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | 固定為 true |

```json
{
  "ok": true
}
```

**範例**

```bash
curl -X POST 'https://你的網域/auth/logout'
```

### `GET /auth/me` — 目前登入者

**認證**：登入 Session

回傳目前 Session 對應的本地使用者。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | integer | 使用者 ID |
| `email` | string \| null | Email |
| `displayName` | string \| null | 顯示名稱 |

```json
{
  "id": 1,
  "email": "me@example.com",
  "displayName": "me@example.com"
}
```

**錯誤**

| HTTP | error | 說明 |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | 未登入或 Session 過期（請重新登入） |

**範例**

```bash
curl -X GET 'https://你的網域/auth/me' \
  -H 'Cookie: session=<登入後的 session cookie>'
```

## 系統

健康檢查、PWA 與文件。

### `GET /healthz` — 健康檢查

**認證**：公開

確認服務存活（監控用）。

**回應 200**

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ok` | boolean | true |
| `ts` | integer | 伺服器時間 epoch ms |

```json
{
  "ok": true,
  "ts": 1763182800000
}
```

**範例**

```bash
curl -X GET 'https://你的網域/healthz'
```

### `GET /manifest.webmanifest` — PWA Manifest

**認證**：公開

安裝為 App 用的 Web App Manifest，start_url / scope 會依 BASE_URL 自動調整。

**回應 200**

```json
{
  "name": "MyCashback 回饋管家",
  "short_name": "MyCashback",
  "start_url": "/"
}
```

**範例**

```bash
curl -X GET 'https://你的網域/manifest.webmanifest'
```

### `GET /firebase-messaging-sw.js` — Service Worker

**認證**：公開

離線快取與 FCM 推播的 Service Worker（JavaScript）。`/sw.js` 為同一檔案的別名。

**回應 200**

```json
/* service worker */
```

**範例**

```bash
curl -X GET 'https://你的網域/firebase-messaging-sw.js'
```

### `GET /sw.js` — Service Worker（別名）

**認證**：公開

同 `/firebase-messaging-sw.js`。

**回應 200**

```json
/* service worker */
```

**範例**

```bash
curl -X GET 'https://你的網域/sw.js'
```

### `GET /api/docs/openapi.json` — 取得 OpenAPI 規格

**認證**：公開

本文件的機器可讀版本（OpenAPI 3.0），可匯入 Postman / Insomnia / Swagger Editor 產生程式碼。

**回應 200**

```json
{
  "openapi": "3.0.3",
  "info": {
    "title": "MyCashback API"
  }
}
```

**範例**

```bash
curl -X GET 'https://你的網域/api/docs/openapi.json'
```
