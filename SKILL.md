# SKILL：Meta 廣告檔案庫系統完整技術規格

本文件提供給 AI 助理作為重建系統的完整規格。閱讀本文件後，AI 應能從零建立一份
功能相同的 Meta 廣告檔案庫系統（不含 AI 分析功能）。

版本：v1.6.0
授權：MIT

## 0. When to Use

當使用者要求：
- 重建一套 Meta / Facebook 廣告檔案庫抓取系統
- 為現有系統加入 Cloudinary 嚴格備份模式
- 為現有系統加入粉專群組與最愛標籤管理
- 修改、擴充、或除錯本系統

## 1. 系統架構總覽

### 1.1 技術棧

- 前端：React 19、Vite 8、Tailwind CSS 4、Recharts 3、React Router 7
- 後端：Node.js 18+、Express 4、ES Module
- 資料庫：Supabase（PostgreSQL 15）+ REST API
- 素材儲存：Cloudinary
- 爬蟲：Apify Actor `curious_coder/facebook-ads-library-scraper`
  （Meta Graph API `/ads_archive` 僅對政治/社會/金融廣告有效，
  對一般商業廣告回 0 筆，故本公開版不使用。底層模組保留但前端不曝光）
- 加密：AES-256-CBC
- 部署：Render / Railway / 自架 VM

### 1.2 Monorepo 結構

```
/
├── client/                   # Vite React 前端
│   ├── src/
│   │   ├── api/client.js     # Axios 實例 + admin token header
│   │   ├── components/
│   │   │   ├── ads/          # AdCard, AdExpandedModal, AdFilters, AdGrid
│   │   │   ├── common/       # EmptyState, ErrorAlert, LoadingSpinner
│   │   │   ├── dashboard/    # StatsOverview, HookStatsWall, FormatPieChart
│   │   │   ├── layout/       # Header, Sidebar, Layout
│   │   │   └── scraper/      # ScrapeForm, JobStatusCard
│   │   ├── contexts/         # JobContext（跨頁面任務追蹤）
│   │   ├── hooks/            # useAds, useFanPages, useJobStatus, useStats, useTheme
│   │   ├── pages/            # Dashboard, Ads, Scraper, Settings, CopyRank
│   │   └── main.jsx
│   ├── vite.config.js        # proxy /api -> localhost:3001
│   └── package.json
├── server/
│   ├── src/
│   │   ├── config/           # env, supabase, cloudinary, google
│   │   ├── jobs/jobManager.js  # 記憶體 Map 追蹤爬蟲任務
│   │   ├── middleware/       # auth, errorHandler
│   │   ├── routes/           # 爬蟲、sheets、fanpages、apifyAccounts、
│   │   │                     # apiKeys、backup、media
│   │   ├── services/         # apify, database, cloudinaryBackup,
│   │   │                     # backup, googleDrive, googleSheets, mediaDownloader
│   │   ├── utils/            # crypto, logger, httpRetry, adFilters
│   │   ├── schema.sql        # 完整建表腳本
│   │   └── index.js          # Express entry
│   └── package.json
├── .env.example
├── package.json              # workspaces: server, client
├── README.md
├── SKILL.md
└── LICENSE
```

## 2. 資料庫 Schema（9 張表）

完整 DDL 見 `server/src/schema.sql`。核心表與設計理由：

### 2.1 fan_pages

```sql
CREATE TABLE fan_pages (
  id UUID PRIMARY KEY,
  page_url TEXT NOT NULL UNIQUE,
  page_name TEXT,
  fb_page_name TEXT,                 -- 從 Apify 回傳資料抓到的粉專名
  numeric_page_id TEXT,              -- FB 內部數字 ID（穩定）
  group_id UUID REFERENCES fan_page_groups(id) ON DELETE SET NULL,
  is_favorite BOOLEAN DEFAULT false, -- 向下相容，等同 favorite_tags.length > 0
  favorite_tags JSONB DEFAULT '[]',  -- 多標籤最愛
  last_scraped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

### 2.2 ads

```sql
CREATE TABLE ads (
  id UUID PRIMARY KEY,
  fan_page_id UUID REFERENCES fan_pages(id) ON DELETE CASCADE,
  ad_archive_id TEXT NOT NULL,
  page_name TEXT,                    -- 抓取當下快照
  ad_body TEXT,
  ad_link_title TEXT,
  ad_link_description TEXT,
  cta_text TEXT,
  display_url TEXT,
  ad_url TEXT,
  format TEXT DEFAULT 'image',       -- image / video / carousel
  media_urls JSONB DEFAULT '[]',
  backup_urls JSONB DEFAULT '[]',    -- Cloudinary 備份 URL
  start_date DATE,
  end_date DATE,
  is_active BOOLEAN DEFAULT true,
  publisher_platforms JSONB DEFAULT '[]',
  scraped_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(fan_page_id, ad_archive_id)
);
```

### 2.3 api_keys 與 apify_accounts

多組 key 輪替，`provider` CHECK 限 `cloudinary` 或 `meta`。`apify_accounts` 獨立表。
所有敏感欄位寫入前以 AES-256-CBC 加密。

### 2.4 backup_settings / backup_logs

單筆設定（is_enabled、cron_expression、SMTP 設定），執行紀錄另表。

### 2.5 關鍵設計決策

1. **去重**：`UNIQUE(fan_page_id, ad_archive_id)`。INSERT 前先查詢已存在的 ID，
   程式端過濾不重複插入
2. **強制更新**：`upsert({ onConflict: 'fan_page_id,ad_archive_id' })`
3. **最愛標籤用 JSONB**：標籤數量少，JSONB 效能足夠，免關聯表
4. **加密欄位**：`apify_accounts.token`、`api_keys.api_key`、`api_keys.api_secret`、
   `backup_settings.smtp_pass`

## 3. 爬蟲管線

### 3.1 爬蟲流程

```
POST /api/scrape { pageUrls, startDate?, endDate?, forceUpdate?, country?, apifyActiveStatus? }
│
├── createJob(UUID) → jobManager（記憶體 Map） → 立即回傳 jobId
│
└── startScrapePipeline(...)  # Apify Actor
    └── 失敗 → updateJob status=error
```

### 3.2 Apify Actor

```javascript
import { ApifyClient } from 'apify-client';
const client = new ApifyClient({ token: apifyToken });
const run = await client.actor('curious_coder/facebook-ads-library-scraper').call({
  urls: ['https://www.facebook.com/ads/library/?...'],
  country: 'TW',
  activeStatus: 'active',
  maxItems: 500,
});
const { items } = await client.dataset(run.defaultDatasetId).listItems();
```

### 3.3 Page ID 解析優先序

1. URL 中已包含數字 ID → 正則 `/profile\.php\?id=(\d+)/` 提取
2. DB 已存 `numeric_page_id` → 直接使用
3. 使用者手動輸入 → 從粉專「資訊透明度」複製粉絲專頁編號
4. 不可靠方式：伺服器 HTML 抓取（FB 回 JS 外殼）

### 3.4 資料轉換（mapApifyItem）

輸出統一為 ads 表的插入格式：

```javascript
{
  fan_page_id, ad_archive_id, page_name,
  ad_body, ad_link_title, ad_link_description,
  cta_text, display_url, ad_url,
  format,                           // image / video / carousel
  media_urls: [...],                // 優先 HD video > images
  start_date, end_date, is_active,
  publisher_platforms: [...],
}
```

**不要預填 `backup_urls`**。upsert 若帶空陣列會覆蓋既有備份連結。`insertAds`
與 `upsertAds` 皆刻意不動此欄位。

### 3.5 空廣告過濾

抓取後過濾掉：無文案、無素材、無標題三者皆空的廣告。

## 4. Cloudinary 嚴格備份模式

### 4.1 設計原則

1. FB CDN 簽名 URL 12~24 小時過期，素材必須永久備份
2. Cloudinary 只是存放層，**去重責任在爬蟲層**（由 `getBackedUpArchiveIds`
   判斷某 ad 是否已完整備份）
3. 三重驗證通過才寫入 `ads.backup_urls`，避免「secure_url 回來但檔案其實沒落地」
   的假成功
4. 前端嚴格模式：未備份顯示「未備份」佔位，絕不 fallback FB CDN

### 4.2 資料夾與 public_id 規則

```javascript
function buildFanPageSlug(pageUrl, numericPageId) {
  const s = String(pageUrl || '').trim();
  const profileMatch = s.match(/profile\.php\?id=(\d+)/i);
  if (profileMatch) return `profile_${profileMatch[1]}`;
  const vanityMatch = s.match(/facebook\.com\/([A-Za-z0-9][A-Za-z0-9._-]{1,60})\/?(?:[?#]|$)/i);
  if (vanityMatch) {
    const name = vanityMatch[1];
    const reserved = new Set(['ads', 'pages', 'profile.php', 'groups', 'events', 'marketplace', 'watch']);
    if (!reserved.has(name.toLowerCase())) {
      return name.replace(/[^A-Za-z0-9_-]/g, '_').substring(0, 60);
    }
  }
  if (/^\d+$/.test(s)) return `page_${s}`;
  if (numericPageId) return `page_${numericPageId}`;
  return s.replace(/^https?:\/\/(www\.)?facebook\.com\/?/i, '')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .substring(0, 60) || 'unknown';
}

function buildFolderPath(slug) {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return `meta-ads/${slug}/${ym}`;
}

function buildPublicId(adArchiveId, mediaUrl) {
  const hash = crypto.createHash('md5').update(mediaUrl).digest('hex').substring(0, 12);
  return `${adArchiveId}_${hash}`;
}
```

### 4.3 上傳與三重驗證

```javascript
async function uploadToCloudinary(buffer, publicId, contentType, folderPath, overwrite = false) {
  return new Promise((resolve, reject) => {
    const resourceType = isVideo(contentType) ? 'video' : 'image';
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        folder: folderPath,
        resource_type: resourceType,
        overwrite,
        invalidate: overwrite,     // 清 CDN 邊緣快取
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result?.secure_url) return reject(new Error('no secure_url'));
        resolve(result.secure_url);
      }
    );
    uploadStream.end(buffer);
  });
}

// 驗證 1：https 字串
if (!url?.startsWith('https://')) continue;

// 驗證 2：secure_url 存在（uploadToCloudinary 內部 reject）

// 驗證 3：Admin API 二次查詢
async function verifyCloudinaryResource(publicId, folderPath, resourceType) {
  const resource = await cloudinary.api.resource(`${folderPath}/${publicId}`, {
    resource_type: resourceType,
  });
  return !!(resource && resource.bytes > 0);
}

if (!await verifyCloudinaryResource(publicId, folderPath, resourceType)) continue;

backupUrls.push(url);
```

### 4.4 爬蟲層去重

```javascript
export async function getBackedUpArchiveIds(fanPageId, archiveIds) {
  if (!archiveIds?.length) return [];
  const { data, error } = await getSupabase()
    .from('ads')
    .select('ad_archive_id, media_urls, backup_urls')
    .eq('fan_page_id', fanPageId)
    .in('ad_archive_id', archiveIds);
  if (error) throw new Error(error.message);
  return (data || [])
    .filter((a) => {
      const mediaCount = Array.isArray(a.media_urls) ? a.media_urls.length : 0;
      const backupCount = Array.isArray(a.backup_urls) ? a.backup_urls.length : 0;
      return mediaCount > 0 && backupCount >= mediaCount;
    })
    .map((a) => a.ad_archive_id);
}
```

### 4.5 多粉專按 fan_page_id 分組備份

**正確模式**：

```javascript
const byFanPage = new Map();
for (const ad of allNewAds) {
  if (!byFanPage.has(ad.fan_page_id)) byFanPage.set(ad.fan_page_id, []);
  byFanPage.get(ad.fan_page_id).push(ad);
}
for (const [fpId, adsOfThisPage] of byFanPage.entries()) {
  const fanPage = await getFanPage(fpId);
  const slug = buildFanPageSlug(fanPage.page_url, fanPage.numeric_page_id);
  let toBackup = adsOfThisPage;
  if (!forceUpdate) {
    const archiveIds = adsOfThisPage.map((a) => a.ad_archive_id);
    const doneIds = new Set(await getBackedUpArchiveIds(fpId, archiveIds));
    toBackup = adsOfThisPage.filter((a) => !doneIds.has(a.ad_archive_id));
  }
  if (toBackup.length === 0) continue;
  await backupAdsMedia(toBackup, slug, jobId, { forceOverwrite: !!forceUpdate });
}
```

**錯誤模式（舊 bug）**：`const fanPageSlug = pageUrls[0].replace(...)` 會把
所有粉專素材丟進第一個粉專資料夾。

## 5. API 路由

| 路由 | 方法 | 說明 |
|------|------|------|
| `/api/auth/verify` | POST | 管理員密碼驗證 |
| `/api/fanpages` | GET/POST | 粉專列表/新增 |
| `/api/fanpages/:id` | PATCH/DELETE | 更新（name/url/group/tags）/刪除 |
| `/api/fanpages/groups/*` | CRUD | 群組管理 |
| `/api/fanpages/favorite-tags/*` | CRUD | 最愛標籤管理 |
| `/api/scrape` | POST | 啟動爬蟲（支援 forceUpdate） |
| `/api/scrape/:jobId` | GET | 查詢任務狀態 |
| `/api/sheets/ads` | GET | 廣告列表（分頁 + 篩選 + 日期範圍） |
| `/api/sheets/ad-counts` | GET | 各粉專廣告計數（活躍/總數） |
| `/api/sheets/stats` | GET | 統計數據 |
| `/api/sheets/media-health` | GET | 備份覆蓋率診斷（需 fanPageId） |
| `/api/apify-accounts/*` | CRUD | Apify 帳號管理（需 admin） |
| `/api/api-keys/*` | CRUD | API 金鑰管理（需 admin） |
| `/api/backup/*` | ALL | 備份功能（需 admin） |
| `/api/media/*` | ALL | 單則素材重抓 |
| `/api/health` | GET | 健康檢查 |

Admin 保護：middleware `auth.js` 檢查 header `X-Admin-Token === config.adminToken`。

## 6. 非同步任務追蹤

### 6.1 後端記憶體 Map

```javascript
// server/src/jobs/jobManager.js
const jobs = new Map();

export function createJob() {
  const id = uuidv4();
  jobs.set(id, {
    id, status: 'pending', stage: null, progress: '', error: null,
    createdAt: Date.now(), lastHeartbeatAt: Date.now(),
  });
  return id;
}

export function updateJob(id, patch) {
  const job = jobs.get(id);
  if (!job) return;
  Object.assign(job, patch, { lastHeartbeatAt: Date.now() });
}

export function getJob(id) {
  return jobs.get(id);
}
```

注意：重啟伺服器會丟失任務。正式部署可改用 Redis / DB 持久化。

### 6.2 前端輪詢 + 跨頁面保留

`client/src/contexts/JobContext.jsx`：`useJobStatus` hook 每 2 秒輪詢
`/api/scrape/:jobId`，狀態存 Context，切頁不中斷。

Stage 列舉：`pending` → `fetching_meta` / `fetching_apify` → `processing` →
`backing_up_media` → `done` / `error`。

## 7. AES-256 加密

```javascript
import crypto from 'crypto';
const KEY = Buffer.from(process.env.ENCRYPTION_KEY, 'utf8'); // 32 bytes

export function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', KEY, iv);
  return iv.toString('hex') + ':' + cipher.update(text, 'utf8', 'hex') + cipher.final('hex');
}

export function decrypt(text) {
  const [ivHex, encrypted] = text.split(':');
  const decipher = crypto.createDecipheriv('aes-256-cbc', KEY, Buffer.from(ivHex, 'hex'));
  return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
}
```

套用欄位：`apify_accounts.token`、`api_keys.api_key`、`api_keys.api_secret`、
`backup_settings.smtp_pass`。讀出時在 service 層 decrypt。

## 8. 前端實作要點

### 8.1 AdCard 嚴格模式縮圖

```jsx
// 只用 backup_urls，不 fallback FB CDN
let thumbnailUrl = null;
for (const u of backupUrls) {
  if (u && !looksLikeVideo(u)) { thumbnailUrl = u; break; }
}
const hasBackup = backupUrls.length > 0;

// 佔位文字：未備份 / Cloudinary 載入失敗（兩態）
```

### 8.2 AdExpandedModal MediaItem 三狀態卡

1. `!backupUrl` → 琥珀色「尚未備份」卡，顯示原始 URL 與 Ad Library 連結
2. `hasError` → 紅色「Cloudinary 備份載入失敗」卡
3. 正常 → `<img>` 或 `<video>` 正常渲染

### 8.3 色盤（Tailwind CSS 4 @theme）

```css
@theme {
  --color-brand: #4A90E2;
  --color-brand-hover: #3A7BD5;
  --color-surface: #FFFFFF;
  --color-page: #F5F7FA;
  --color-border: #D1D5DB;
  --color-text: #333333;
  --color-text-secondary: #666666;
  --color-success: #5AC8A5;
  --color-error: #F06292;
  --color-warning: #FFB74D;
  --color-info: #4FC3F7;
  --color-dark-bg: #1A1D23;
  --color-dark-surface: #22262E;
  --color-dark-border: #333840;
  --color-dark-text: #E0E0E0;
  --color-dark-text-secondary: #9CA3AF;
}
```

### 8.4 元件規則

- 字體：Inter + Noto Sans TC（Google Fonts）
- 圓角：8px 按鈕/輸入框、12px 卡片
- 陰影：`shadow-sm`，hover 改 `shadow-md`
- 深色切換：月亮 +「暗色」/ 太陽 +「亮色」
- 響應式：Sidebar 手機收合 + 漢堡選單

## 9. 部署

### 9.1 Render

- Build：`npm install && npm run build`
- Start：`npm run start`
- Environment：Node
- 環境變數：複製 `.env` 所有項目，`NODE_ENV=production`，`CORS_ORIGIN` 改為
  Render URL

### 9.2 前後端路由

生產環境後端 `server/src/index.js` 會掛載 `../../client/dist` 為靜態檔案，
所有非 `/api/*` 路由 fallback 到 `index.html`（SPA）。

## 10. 測試與驗證建議

1. `node --check` 所有後端 .js 檔
2. 前端 JSX 無法直接 check，用 Python 做括號平衡驗證
3. 建立 Cloudinary 空帳號驗證資料夾命名

## 11. 已知限制與延伸規劃

### 11.1 已知限制

- Apify 的 `apify/facebook-ads-scraper` 與
  `curious_coder/facebook-ads-library-scraper` 自 2026-04 起受 FB 反爬影響，
  需搭配 P0 登入 cookie 強化

### 11.2 延伸規劃

1. **P0｜Apify Actor 攜帶登入 cookie**：新增 `apify_sessions` 表，人工匯出
   FB 登入 cookie 加密儲存，Actor input 帶入 cookies，`downloadWithRetry` 同步帶
   cookie 取較長壽命素材，失效自動切換下一組
2. **P1｜單則廣告「重新備份」按鈕**：`POST /api/ads/:id/rebackup`
3. **P2｜Cloudinary 健康檢查 job**：定期掃描 backup_urls 是否仍可存取，404 清除
4. **P2｜Cloudinary 孤兒檔案清理 job**：比對 Cloudinary 實際檔案 vs DB 引用
5. **P3｜`/admin/cloudinary-usage` 管理介面**：顯示儲存、頻寬、轉換額度
6. **P3｜`backup_urls` 結構化（Phase 2）**：從 `string[]` 改為
   `[{media_url, cloudinary_url, verified_at, public_id}]`

## 12. 重建指引（給 AI）

若使用者要求基於本規格重建系統，建議順序：

1. 用 `npm create vite@latest` 建前端專案（React）
2. 手動建後端 Express 專案（ESM、nodemon）
3. 在專案根建立 workspaces 的 `package.json`
4. 註冊 Supabase，跑完 `schema.sql`
5. 複製本規格的 `server/src/config/env.js` 環境變數列表
6. 實作順序：
   - `server/src/utils/crypto.js`（加密 helper）
   - `server/src/config/supabase.js`（Supabase 客戶端）
   - `server/src/services/database.js`（所有 DB 查詢 helper）
   - `server/src/routes/auth`、`fanpages`、`apiKeys`、`apifyAccounts`
   - `server/src/services/apify.js`
   - `server/src/services/cloudinaryBackup.js`（三重驗證流程）
   - `server/src/routes/scraper.js` + `jobManager.js`
   - `server/src/routes/sheets.js`
   - 前端：Layout → Pages → Components
7. 最後加備份、媒體、健康檢查端點

完成標準：
- `npm run dev` 可同時啟動前後端
- 能新增粉專、觸發抓取、看到 JobStatusCard 即時進度
- Cloudinary 資料夾按 `meta-ads/{slug}/{YYYY-MM}` 正確建立
- AdCard 嚴格模式：有 backup 顯示圖片，無 backup 顯示佔位
