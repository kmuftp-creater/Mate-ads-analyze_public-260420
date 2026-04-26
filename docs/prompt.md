# 提示詞：Meta 廣告檔案庫系統

將本檔丟給 AI 助理（Claude / Gemini / Antigravity / Copilot 等），
AI 即可按此規格幫你建置一份功能等同的系統。
建議搭配同目錄的 `../SKILL.md` 一起提供給 AI，規格更完整。

本檔依「概述 → 功能模組 → 逐模組提示詞」結構組織。使用者可以：

- 整份丟給 AI 要求一次重建
- 或挑單一模組請 AI 協助實作

---

## 1. 產品概述

**產品名稱：** Meta 廣告檔案庫系統

**一句話定位：** 自架 Facebook / Instagram 廣告檔案庫抓取與素材永久備份工具。

**核心價值：**

1. 把 Meta 廣告檔案庫的公開資料結構化寫入自己的資料庫
2. 解決 FB CDN 簽名 URL 12 至 24 小時失效導致素材消失的問題
3. 提供儀表板、Hook 文案分析、格式分佈等瀏覽視角
4. 管理多個粉專、多組爬蟲 Token，定期備份 CSV

**技術棧：**

- 前端：React 19、Vite 8、Tailwind CSS 4、Recharts
- 後端：Node.js 18、Express 4、ES Module
- 資料庫：Supabase（PostgreSQL 15）
- 素材備份：Cloudinary
- 爬蟲：Apify Actor `curious_coder/facebook-ads-library-scraper`
- 部署：Render / 本機 localhost

---

## 2. 核心功能

### A. 粉專與群組管理

- 批次新增粉絲頁 URL（支援 vanity URL 與 `profile.php?id=` 兩種格式）
- 粉專分組（例如「電商保養品」「直播詐騙」「交友 App」）
- 多標籤最愛系統（可建立「重點監測」「競品」「參考素材」等自訂標籤）

### B. 自動化爬蟲

- 使用 Apify API 抓取 Meta 廣告檔案庫
- 以 `adArchiveID` 去重，避免重複寫入
- 支援圖片、影片、輪播格式
- 非同步任務模型：前端丟任務後可自由切換頁面，背景持續執行
- 即時進度回報（目前處理第幾筆、處理中的粉專名稱、執行時長）

### C. 素材永久備份（Cloudinary 嚴格模式）

- 自動下載廣告圖片 / 影片
- 三重驗證上傳 Cloudinary：`https` 前綴 + `secure_url` + Admin API `bytes > 0`
- 資料夾結構：`meta-ads/{fanPageSlug}/{YYYY-MM}/{archiveId}_{md5前12碼}`
- 前端嚴格模式：只讀取備份連結，不 fallback 到 FB CDN，避免顯示 404
- 未備份廣告顯示「未備份」佔位狀態卡

### D. 情報儀表板

- **Hook 統計牆**：Top 10 廣告文案第一句與出現頻次
- **格式分佈**：圖片 / 影片 / 輪播的圓餅圖
- **素材檢索器**：卡片式瀏覽廣告，支援格式篩選、文字搜尋、粉專切換
- **單則廣告展開**：展開全文、播放影片、瀏覽輪播

### E. 資料備份

- 一鍵匯出所有廣告為 CSV，寄送到指定 Email
- 定期備份（cron 表達式）：每天 / 每週一 / 每月、自訂排程
- 備份記錄表：成功 / 失敗、檔案大小、是否寄出

### F. 多帳號與多金鑰管理

- Apify Token 多組輪替（月用量追蹤，超額自動切換）
- Cloudinary 金鑰管理
- 敏感欄位 AES-256-CBC 加密儲存於資料庫

---

## 3. 逐模組提示詞

以下每段提示詞都可以單獨給 AI，請 AI 針對該模組實作。

---

### 模組一：Apify 爬蟲服務

【PROMPT 怎麼寫？】

「我要在 Node.js Express 後端建立一個爬蟲服務，整合 Apify Client。
Actor 使用 `curious_coder/facebook-ads-library-scraper`。

輸入參數：
- `pageUrls`：Facebook 粉絲頁 URL 陣列（每行一個）
- `startDate` / `endDate`：選填日期區間
- `country`：預設 `'ALL'`，會自動展開為多國 URL 陣列
- `activeStatus`：預設 `'all'`

流程：
1. 建立 jobId（UUID），寫入記憶體 Map 追蹤狀態
2. 非同步啟動 Apify run，立即回傳 jobId 給前端
3. 解析回傳資料，以 `adArchiveID` 去重
4. 粉專 URL 若為 `profile.php?id=XXX` 格式要能正確解析
5. 每處理完一筆廣告更新 `job.progress`，供前端輪詢

寫入 Supabase `ads` 表時使用 upsert（onConflict = fan_page_id + ad_archive_id），
空文案 + 空素材 + 空標題的廣告視為無效，過濾掉。

**不要預填 `backup_urls` 欄位**（upsert 會覆蓋既有備份連結）。」

【你要做什麼？】

1. 到 https://apify.com 註冊帳號
2. Settings → API & Integrations → 複製 Personal API Token
3. 把 Token 貼給 AI 或存入 `.env` 的 `APIFY_TOKEN`
4. Apify 免費額度每月 5 美元，一次抓一個粉專約 0.02 美元

---

### 模組二：Supabase 資料庫

【PROMPT 怎麼寫？】

「幫我設計 Supabase（PostgreSQL 15）資料表，需要 9 張表：

1. `users`：Google OAuth 登入、管理員審核
2. `fan_page_groups`：粉專群組
3. `fan_pages`：粉專主表，含 `numeric_page_id`、`favorite_tags JSONB`
4. `favorite_tags`：多標籤最愛（可自訂顏色）
5. `ads`：廣告主表，含 `media_urls JSONB`、`backup_urls JSONB`、
   `publisher_platforms JSONB`，`(fan_page_id, ad_archive_id)` 複合 UNIQUE
6. `apify_accounts`：多組 Apify Token，`monthly_usage`、`monthly_limit`
7. `api_keys`：其他服務金鑰（Cloudinary 等），`provider` CHECK 約束，
   `api_key` 和 `api_secret` AES-256 加密儲存
8. `backup_settings`：定期備份設定，cron、SMTP
9. `backup_logs`：備份歷史記錄

全部啟用 RLS，policy 用 `FOR ALL USING (true) WITH CHECK (true)`
（因 service_role 在後端存取，不需細粒度授權）。

建立索引：`ads.fan_page_id`、`ads.ad_archive_id`、`ads.start_date`、
`ads.format`、`ads.scraped_at`、`fan_pages.group_id`、`fan_pages.is_favorite`。」

【你要做什麼？】

1. 到 https://supabase.com 註冊專案
2. 取得 Project URL 與 **service_role** key（Legacy 分頁那個）
3. SQL Editor 執行 `server/src/schema.sql`
4. 貼 URL 與 key 到 `.env` 的 `SUPABASE_URL`、`SUPABASE_KEY`

---

### 模組三：Cloudinary 嚴格備份

【PROMPT 怎麼寫？】

「我要寫一個 Cloudinary 備份服務，把 FB 的圖片 / 影片轉存 Cloudinary。

**偽裝請求：** 下載 FB CDN 素材時，Header 必須帶 `User-Agent` 和 `Referer`
偽裝為瀏覽器，否則會被擋下。

**三重驗證：**

1. 上傳後必須回傳 `https://` 開頭的 URL
2. 必須有 `secure_url` 欄位
3. 用 `cloudinary.api.resource(public_id)` 驗證 `bytes > 0`

**資料夾結構：** `meta-ads/{fanPageSlug}/{YYYY-MM}/{public_id}`

`fanPageSlug` 從粉專 URL 解析：
- `facebook.com/example_brand/` → `example_brand`
- `facebook.com/profile.php?id=123` → `profile_123`
- 純數字 fallback → `page_{numericPageId}`

`public_id` = media URL 的 md5 hash 前 12 字元，跨月重抓相同素材不會重複上傳。

**爬蟲層去重：** 新增廣告前查詢該粉專下已有備份的 `ad_archive_id` 清單，
備份數 >= 素材數的廣告直接跳過下載。

**嚴格模式：** 前端不 fallback 到 FB CDN。未備份廣告顯示「未備份」佔位卡。」

【你要做什麼？】

1. 到 https://cloudinary.com/users/register/free 免費註冊
2. Dashboard 取得 Cloud Name、API Key、API Secret
3. 貼回 `.env` 或系統「設定」頁面
4. 免費額度 25 GB 儲存、URL 永久有效

---

### 模組四：前端 React 儀表板

【PROMPT 怎麼寫？】

「用 React 19 + Vite 8 + Tailwind CSS 4 + Recharts 建立前端。

頁面：
- **儀表板**：KPI 卡片（總廣告數、活躍數、追蹤粉專數）、
  Top 10 Hook 統計牆、格式圓餅圖
- **爬蟲**：粉專管理列表、新增粉專表單、JobStatusCard 即時進度
- **廣告瀏覽**：上方粉專分頁按鈕、搜尋框、格式篩選、AdGrid 網格、
  點卡片展開 AdExpandedModal
- **設定**：管理員密碼登入、Apify 帳號、API 金鑰、備份設定四個分頁

元件規則：
- 所有卡片用 Tailwind `rounded-[8px]`、`border-border`、`shadow-sm`
- 深色模式用 `dark:` 前綴 + CSS 變數（`@theme` block 定義 `--color-*`）
- MediaItem 三狀態：正常（顯示圖片/影片）、未備份（琥珀色佔位）、失敗（紅色佔位）
- AdCard 嚴格模式：只讀 `backup_urls`，無值顯示未備份佔位
- JobStatusCard 顯示執行時長（每秒更新）、目前處理第幾筆、處理中的粉專名稱

狀態管理：
- JobContext 跨頁面追蹤爬蟲任務
- useFanPages、useAds、useStats、useJobStatus 等 hooks 封裝 API 呼叫
- 深色模式用 useTheme hook 存 localStorage」

【你要做什麼？】

無需外部操作，AI 即可實作。建議依序做：Layout → Pages 骨架 → Components → Hooks → 樣式。

---

### 模組五：加密與管理員驗證

【PROMPT 怎麼寫？】

「安全層需求：

1. 敏感欄位加密：`apify_accounts.token`、`api_keys.api_key`、
   `api_keys.api_secret`、`backup_settings.smtp_pass` 全部用 AES-256-CBC，
   key 從 `ENCRYPTION_KEY` 環境變數取，格式 `iv:ciphertext`（hex）

2. 管理員驗證：設定頁面的所有寫入 API（`POST/PUT/DELETE /api/apify-accounts`、
   `/api/api-keys`、`/api/backup/settings`）都要通過 `X-Admin-Token` header 檢查，
   比對 `ADMIN_TOKEN` 環境變數

3. 前端 axios 攔截器：登入後從 localStorage 讀 admin token 自動加入 header；
   `401` 時清除並回登入頁

4. `.env` 絕對不 commit，GitHub push 前用 `.gitignore` 擋掉」

【你要做什麼？】

1. 產生 `ENCRYPTION_KEY`：執行 `openssl rand -hex 16`
2. 自訂 `ADMIN_TOKEN`（至少 16 位，例如 `MySecretAdmin2026!`）
3. 兩者都放進 `.env`，線上版（Render）環境變數要設相同值

---

### 模組六：非同步任務模型

【PROMPT 怎麼寫？】

「爬蟲不能阻塞 HTTP response（可能跑 30 秒以上）。用記憶體 Map 實作 jobManager：

- `createJob()` 回傳 UUID，存入 Map，status = `running`
- 背景執行 pipeline，每筆廣告更新 `job.progress = { current, total, currentPage }`
- 同步更新 `job.lastHeartbeatAt`
- 完成後 status = `success` / `error`，保留 30 分鐘供查詢
- `GET /api/scrape/:jobId` 供前端輪詢（每 2 秒一次）

前端 useJobStatus hook：
- 從 JobContext 取出當前 jobId 列表，輪詢各 job 狀態
- JobStatusCard 顯示執行時長（`Date.now() - job.startedAt`）、進度條、目前粉專

多粉專抓取：pipeline 內部按 fan_page 分組、序列執行，
每組完成後才開始下一個 Cloudinary 備份批次。」

【你要做什麼？】

無需外部操作。

---

### 模組七：部署（本機 vs 線上）

【PROMPT 怎麼寫？】

「請建立兩種部署方式的設定：

**本機版：**
- `npm run dev` 同時啟動前後端（用 concurrently）
- 前端 Vite proxy `/api` → `http://localhost:3001`
- `.env` 放專案根目錄

**線上版（Render）：**
- `npm run build` 產生 `client/dist`
- `npm start` 啟動後端並掛載 `client/dist` 為靜態檔案
- 所有非 `/api/*` 路由 fallback 到 `index.html`（SPA）
- `NODE_ENV=production`、`CORS_ORIGIN` 設為 Render 分配的 URL

兩種部署共用同一組 Supabase 資料庫時，`ENCRYPTION_KEY` 必須相同。」

【你要做什麼？】

**本機版：** 設定 `.env` → `npm install` → `npm run dev` 完成。

**線上版：**

1. 安裝 Git：https://git-scm.com/downloads
2. 註冊 GitHub，建 Private repo
3. `git init && git add . && git commit && git push` 推上去
4. 註冊 Render.com，New Web Service 連結你的 repo
5. Build Command `npm install && npm run build`，Start Command `npm start`
6. Environment Variables 依 `.env.example` 逐一填入
7. Create Web Service，等 2 至 5 分鐘部署完成

---

## 4. 建置完成驗收標準

AI 產出的系統應通過以下測試：

1. `npm run dev` 可同時啟動前後端，無錯誤
2. 在「設定」頁用 `ADMIN_TOKEN` 登入並新增 Apify Token
3. 在「爬蟲」頁貼入一個粉專 URL，任務卡即時顯示進度
4. 完成後「廣告瀏覽」頁可看到卡片，點擊展開有媒體
5. 若設定 Cloudinary，素材顯示為 Cloudinary URL（`res.cloudinary.com`）
6. 資料庫 `ads` 表與 `backup_urls` JSONB 有值
7. Cloudinary 資料夾結構 `meta-ads/{slug}/{YYYY-MM}/` 正確建立
8. 切換頁面不中斷爬蟲任務
9. 深色模式切換正常且記憶
10. 一鍵備份可下載 CSV

---

## 5. 給 AI 的額外叮嚀

1. **嚴守既定命名**：不要把 `fan_pages` 改成 `pages`，不要把 `ad_archive_id` 改成 `archive_id`
2. **ES Module**：後端全用 `import/export`，不要混用 CommonJS
3. **不要預填 `backup_urls`**：任何 `insertAds` / `upsertAds` 都不可帶此欄位
4. **不要引入 Prisma / TypeORM**：直接用 `@supabase/supabase-js`
5. **不要用 localStorage 存敏感 token**：admin token 可以（由管理員自己設定），
   但 Apify / Cloudinary token 絕對只能在後端處理
6. **MediaItem 嚴格模式**：前端禁止 fallback 到 FB CDN，無備份就顯示佔位

完成後請把 `.env.example` 附給使用者，並列出所有需要申請的外部服務清單。
