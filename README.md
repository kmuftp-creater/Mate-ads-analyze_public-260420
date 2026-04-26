# Meta 廣告檔案庫系統

Facebook / Instagram 廣告檔案庫抓取、瀏覽與素材永久備份的自架工具。
透過 Apify Actor 抓取 Meta 廣告檔案庫資料，Supabase 作為資料庫，
Cloudinary 永久備份廣告素材，避免 Facebook CDN 連結過期後素材消失。

版本：v1.6.0（2026-04-17）
授權：MIT

---

## 目錄

本教學分兩條路：

- **本機版（localhost）**：適合自己一個人用，不用花錢買網域，關電腦就不能用
- **線上版（Render）**：部署到雲端，24 小時可用、可分享給同事，免費方案有 15 分鐘休眠

先完成共同步驟（1 ~ 4），再依需求選擇「只做 5」或「做 5 + 6」。

1. [安裝 Node.js](#1-安裝-nodejs)
2. [註冊 Supabase 並建立資料庫](#2-註冊-supabase-並建立資料庫)
3. [註冊 Apify 並取得 API Token](#3-註冊-apify-並取得-api-token)
4. [下載專案原始碼並設定環境變數](#4-下載專案原始碼並設定環境變數)
5. [本機版：在自己電腦啟動](#5-本機版在自己電腦啟動localhost)
6. [線上版：部署到 Render](#6-線上版部署到-render)
7. [使用系統](#7-使用系統)
8. [選填：Cloudinary 素材永久備份](#8-選填cloudinary-素材永久備份)
9. [常見問題排除](#9-常見問題排除)

---

## 1. 安裝 Node.js

本系統使用 Node.js 18 以上版本。

### 1.1 檢查是否已安裝

開啟終端機（Windows 用 PowerShell，Mac 用 Terminal），輸入：

```bash
node --version
```

顯示 `v18.x.x` 或更高版本即可跳到第 2 步。

### 1.2 安裝

1. 前往 https://nodejs.org
2. 下載左邊的 **LTS** 版本
3. 執行安裝檔，所有選項保持預設
4. 安裝完成後關閉所有終端機，重新開啟一個新的
5. 再次執行 `node --version` 確認

### 1.3 Windows PowerShell 權限問題

如果執行 `npm` 指令時遇到紅色 `PSSecurityException` 錯誤，執行一次：

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

出現確認時輸入 `Y`。

---

## 2. 註冊 Supabase 並建立資料庫

Supabase 是本系統的核心資料庫（PostgreSQL），免費額度 500 MB。

### 2.1 註冊

1. 前往 https://supabase.com，點「Start your project」
2. 用 GitHub 帳號登入（沒有 GitHub 帳號先到 https://github.com 註冊）

### 2.2 建立專案

1. 點「New project」
2. 填寫：
   - **Name**：`meta-ads-archive`（自訂）
   - **Database Password**：隨意設一組密碼（記下來備用）
   - **Region**：選「Northeast Asia (Tokyo)」或「Southeast Asia (Singapore)」
3. 點「Create new project」，等 1 至 2 分鐘

### 2.3 取得連線資訊

需要兩個值：Project URL 和 service_role key，分別在不同位置。

**取得 Project URL：**

1. 點左側的「Settings」（齒輪圖示）
2. 點「General」
3. 找到「Project ID」，點右側的「Copy」複製
4. 你的 `SUPABASE_URL` = `https://你的ProjectID.supabase.co`
5. 例如 Project ID 是 `xivjuswvyxjhngkluyhq`，則 URL 是 `https://xivjuswvyxjhngkluyhq.supabase.co`

**取得 service_role key：**

1. 在 Settings 左側點「API Keys」
2. 頁面上方有兩個分頁，點「Legacy anon, service_role API keys」
3. 找到 **service_role**（紅色 secret 標籤那行）→ 點「Reveal」→ 點「Copy」
4. 格式為 `eyJhbGciOiJI...`，這是你的 `SUPABASE_KEY`

> service_role key 擁有完整資料庫存取權，只能放在後端。不要提交到公開 GitHub，
> 不要貼在聊天群組。

| 值 | 來源位置 | 範例 |
|----|---------|------|
| `SUPABASE_URL` | Settings → General → Project URL | `https://abcdef.supabase.co` |
| `SUPABASE_KEY` | Settings → API Keys → Legacy → service_role | `eyJhbGciOiJI...` |

### 2.4 建立資料表

1. 點左側的「SQL Editor」
2. 點「+ New query」
3. 打開專案中的 `server/src/schema.sql`，完整複製全部內容貼到 SQL Editor
4. 點右上角「Run」
5. 出現「Success」代表完成

### 2.5 驗證

點左側「Table Editor」，確認出現 9 張資料表：
`users`、`fan_page_groups`、`favorite_tags`、`fan_pages`、`ads`、
`apify_accounts`、`api_keys`、`backup_settings`、`backup_logs`

---

## 3. 註冊 Apify 並取得 API Token

Apify 是爬蟲平台，本系統用它抓取 Facebook 廣告檔案庫。

### 3.1 註冊

1. 前往 https://console.apify.com/sign-up
2. 用 Google 或 Email 註冊

### 3.2 取得 Token

1. 左側選單底部點「Settings」
2. 上方分頁點「API & Integrations」
3. 找到「Personal API tokens」，點預設 Token 右側的複製圖示
4. Token 格式：`apify_api_xxxxxxxxxxxxxxxxx`

### 3.3 費用

| 項目 | 內容 |
|------|------|
| 免費額度 | 每月 5 美元（每月 1 號重置，長期有效） |
| 定價 | 約 5.80 美元 / 1,000 筆廣告 |
| 免費可抓 | 約 800 筆/月 |

多帳號策略：註冊多個 Apify 帳號，在系統設定頁面新增多組 Token，系統會自動輪替。

---

## 4. 下載專案原始碼並設定環境變數

### 4.1 下載原始碼

將整個 `public ads260420` 資料夾複製到你想存放專案的位置，或從你自己的
GitHub Repository clone。

```bash
cd /path/to/workspace
# 假設已將資料夾命名為 meta-ads-archive
cd meta-ads-archive
```

### 4.2 複製環境變數範本

Mac / Linux：

```bash
cp .env.example .env
```

Windows PowerShell：

```powershell
Copy-Item .env.example .env
```

### 4.3 編輯 `.env`

用記事本或 VS Code 打開 `.env`，需要填 5 個必填值：

```bash
APIFY_TOKEN=你的Apify Token
SUPABASE_URL=你的Supabase Project URL
SUPABASE_KEY=你的Supabase service_role key
ADMIN_TOKEN=自訂一組至少16位的管理員密碼
ENCRYPTION_KEY=自訂一組32位隨機字串
```

**ADMIN_TOKEN：** 自訂一組密碼，用於登入系統的「設定」頁面。
例如：`MySecretAdmin2026!`

**ENCRYPTION_KEY：** 用於加密資料庫中的 API key 和密碼。任意 32 位字串皆可，
例如：`a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6`

> 本機版和線上版如果共用同一個 Supabase 資料庫，`ENCRYPTION_KEY` 兩邊必須相同，
> 否則雲端無法解密本機已加密的資料。

### 4.4 安裝相依套件

在專案根目錄執行：

```bash
npm install
```

這會同時安裝 `server/` 與 `client/` 兩個 workspace 的所有相依套件。
約 2 至 5 分鐘完成。

---

## 5. 本機版：在自己電腦啟動（localhost）

適合一個人用、不想花錢買網域、不需要遠端存取。

### 5.1 啟動開發伺服器

```bash
npm run dev
```

後端會跑在 `http://localhost:3001`，前端跑在 `http://localhost:5173`。

### 5.2 開啟系統

瀏覽器打開 http://localhost:5173

你會看到左側導覽列有四個頁面：儀表板、爬蟲、廣告瀏覽、設定。

### 5.3 管理員登入並新增 Apify 帳號

1. 點左側「設定」
2. 輸入你在 `.env` 設定的 `ADMIN_TOKEN` 密碼，點「登入」
3. 登入後在「Apify 帳號」區塊，填入名稱和 Token，點「新增」

> 設定頁面需要管理員密碼才能進入，防止未授權的人修改 API 金鑰和系統設定。
> Token 和 API 金鑰存入資料庫時會自動加密。

### 5.4 關閉系統

在終端機按 `Ctrl + C` 停止。下次要用時，重新執行 `npm run dev` 即可。

本機版做完了。要開始抓廣告請跳到 [第 7 章 使用系統](#7-使用系統)。

---

## 6. 線上版：部署到 Render

Render 是雲端部署平台，推送程式碼後自動建置上線。免費方案持續有效
（不是一次性額度），但 15 分鐘沒人存取會自動休眠，下次打開要等約 30 秒啟動。

### 6.1 費用

| 方案 | 內容 |
|------|------|
| Free | 每月 750 小時免費（足夠全月運行），持續有效 |
| 限制 | 15 分鐘沒有人存取會自動休眠 |
| Starter | 每月 7 美元，關閉休眠 |

> 休眠只影響第一次載入速度，不影響爬蟲任務（任務在背景執行，只要服務醒著就會跑完）。

### 6.2 安裝 Git

如果還沒安裝 Git：

1. 前往 https://git-scm.com/downloads
2. 下載對應系統的安裝檔，執行安裝，所有選項保持預設
3. 安裝完成後關閉並重新開啟終端機
4. 執行 `git --version` 確認安裝成功

### 6.3 註冊 GitHub 並建立 Repository

1. 前往 https://github.com，如果沒有帳號先註冊
2. 登入後，點右上角「+」→「New repository」
3. 填寫：
   - Repository name：`meta-ads-archive`
   - 選「Private」（私人）
   - 其他保持預設
4. 點「Create repository」
5. 建立完成後會看到一個頁面，上面有推送指令，**先不要關閉這個頁面**

### 6.4 推送程式碼到 GitHub

開啟終端機，`cd` 到專案資料夾，依序執行：

```bash
git init
git add .
git commit -m "Initial commit"
```

接著設定遠端並推送（把 `你的GitHub帳號` 替換成你的帳號名稱）：

```bash
git remote add origin https://github.com/你的GitHub帳號/meta-ads-archive.git
git branch -M main
git push -u origin main
```

> 第一次推送時，終端機可能會彈出 GitHub 登入視窗，登入即可。
> 如果出現 `fatal: remote origin already exists.`，先執行 `git remote remove origin` 再重新加。

推送完成後，回到 GitHub 頁面重新整理，確認程式碼已出現。

### 6.5 註冊 Render

1. 前往 https://render.com
2. 點「Get Started for Free」
3. 選「GitHub」登入（用你推送程式碼的那個 GitHub 帳號）
4. 授權 Render 存取你的 GitHub

### 6.6 建立 Web Service

1. 在 Render Dashboard，點「+ New」→「Web Service」
2. 選「Build and deploy from a Git repository」，點「Next」
3. 找到你的 `meta-ads-archive` repo，點「Connect」
4. 填寫設定：

| 欄位 | 填入 |
|------|------|
| Name | `meta-ads-archive`（或任意名稱，會成為你的網址） |
| Region | `Singapore (Southeast Asia)`（離台灣最近） |
| Branch | `main` |
| Runtime | `Node` |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |
| Instance Type | 選「Free」 |

5. **先不要按「Create Web Service」**，往下設定環境變數

### 6.7 設定環境變數

在同一個頁面往下滾，找到「Environment Variables」區塊，點「Add Environment Variable」，
把本機 `.env` 裡的內容逐一新增：

| Key | Value |
|-----|-------|
| `PORT` | `3001` |
| `NODE_ENV` | `production` |
| `APIFY_TOKEN` | 你的 Apify Token |
| `SUPABASE_URL` | 你的 Supabase Project URL |
| `SUPABASE_KEY` | 你的 Supabase **service_role** key |
| `ADMIN_TOKEN` | 與本機 `.env` 設定相同 |
| `ENCRYPTION_KEY` | 與本機 `.env` 設定相同（否則無法解密已加密資料） |
| `CORS_ORIGIN` | `*`（部署成功後建議改為 Render 分配的 URL） |

> Cloudinary 相關的變數是選填，有設定的話也加上去。
> `ENCRYPTION_KEY` 本機和雲端必須相同。

### 6.8 建立並部署

1. 環境變數填完後，點最下方的「Create Web Service」
2. Render 會開始建置，頁面會顯示建置日誌
3. 建置過程約 2 至 5 分鐘
4. 看到 `Your service is live` 或日誌顯示 `Server running on port 3001` 就是成功

### 6.9 取得公開網址

部署成功後，頁面上方會顯示你的網址，格式為：

```
https://meta-ads-archive.onrender.com
```

用瀏覽器打開這個網址即可存取。進入「設定」頁面用 `ADMIN_TOKEN` 登入後新增
Apify 帳號即可開始抓廣告。

> 第一次打開或休眠後打開，需要等約 30 秒讓服務啟動。之後的操作都是即時的。

### 6.10 後續更新

每次修改程式碼後，推送到 GitHub，Render 會自動重新部署：

```bash
git add .
git commit -m "update: 描述你改了什麼"
git push
```

通常 2 至 5 分鐘後自動更新上線。

---

## 7. 使用系統

不論是本機版還是線上版，介面與操作完全相同。

### 7.1 抓取廣告

1. 點左側「爬蟲」
2. 在文字框輸入 Facebook 粉絲頁網址（每行一個），支援：
   - vanity URL：`https://www.facebook.com/example_brand/`
   - profile ID：`https://www.facebook.com/profile.php?id=1234567890123456`
3. 選填日期範圍
4. 點「開始抓取」

系統流程：Apify 抓取 → adArchiveID 去重 → 寫入 Supabase → 完成

### 7.2 管理粉專

在爬蟲頁面的「已儲存粉專」區塊：

| 操作 | 說明 |
|------|------|
| 星號圖示 | 加入 / 取消「我的最愛」 |
| 垃圾桶圖示 | 刪除粉專（包含所有廣告） |
| 核取方塊 | 選取粉專進行批次抓取 |
| 「一鍵選取我的最愛」 | 快速選取所有最愛粉專 |

### 7.3 瀏覽廣告

1. 點左側「廣告瀏覽」
2. 上方粉專按鈕切換檢視
3. 搜尋框搜尋文案、格式按鈕篩選
4. 點卡片展開全文、查看素材
5. 勾選卡片左上角核取方塊，點「刪除已選」批次刪除

### 7.4 儀表板

Top 10 Hook 文案、格式分佈圖，可依粉專切換統計。

### 7.5 深色模式

右上角點月亮 / 太陽圖示切換。設定會記住（存在瀏覽器 localStorage）。

### 7.6 備份功能

在「設定」→「備份」分頁中操作。

**一鍵備份：** 點「一鍵備份並寄送」，系統會匯出所有資料為 CSV，
如已設定 SMTP 會自動寄送附件到指定信箱。

**定期備份：** 勾選「啟用定期備份」，選擇頻率或自訂 cron 表達式。

Gmail 應用程式密碼取得方式：

1. 前往 https://myaccount.google.com/apppasswords
2. 需要先開啟兩步驗證
3. 建立一組應用程式密碼，選「郵件」
4. 取得 16 位密碼（格式 `xxxx xxxx xxxx xxxx`），填入 SMTP 密碼欄位

---

## 8. 選填：Cloudinary 素材永久備份

廣告圖片來自 Facebook CDN，簽名 URL 會在 12 至 24 小時內過期。
Cloudinary 可永久備份，避免素材消失。

> **嚴格模式（v1.6.0 起預設）**：前端只讀取 `backup_urls`，不 fallback 到 FB CDN。
> 未備份的廣告會顯示「未備份」佔位。若未啟用 Cloudinary，素材欄位將一律顯示佔位。

### 8.1 註冊

1. 前往 https://cloudinary.com/users/register/free
2. 註冊後進入 Dashboard

### 8.2 取得金鑰

Dashboard 上方會顯示：

| 欄位 | 用途 |
|------|------|
| Cloud Name | 識別碼 |
| API Key | 認證金鑰 |
| API Secret | 認證密碼（點眼睛圖示顯示） |

### 8.3 設定到系統

在系統「設定」頁面 →「API 金鑰」分頁：

1. 選擇 Provider「Cloudinary」
2. 填入 API Key 與 API Secret
3. 點「儲存」

或在 `.env` 直接設定：

```bash
CLOUDINARY_CLOUD_NAME=xxx
CLOUDINARY_API_KEY=xxx
CLOUDINARY_API_SECRET=xxx
```

免費額度：25 GB 儲存空間，URL 永久有效。

### 8.4 資料夾結構（v1.6.0）

備份檔案存放於：

```
meta-ads/{fanPageSlug}/{YYYY-MM}/{archiveId}_{md5前12碼}
```

- `fanPageSlug` 由 `buildFanPageSlug` 從粉專 URL 解析：
  - `facebook.com/example_brand/` → `example_brand`
  - `facebook.com/profile.php?id=1234567890123456` → `profile_1234567890123456`
  - 純數字 fallback → `page_{numericPageId}`
- 年月分層便於日後整月清理
- `public_id` 使用 media URL md5 hash 前 12 字元達成天然去重，跨月重抓相同素材不會重複上傳

---

## 9. 常見問題排除

| 錯誤訊息 / 狀況 | 原因 | 解法 |
|---------------|------|------|
| `User was not found or authentication token is not valid` | Apify Token 無效 | 到 Apify Settings 重新複製 Token |
| `relation "fan_pages" does not exist` | SQL 沒執行 | 回到第 2.4 步重做 |
| 圖片顯示「未備份」佔位 | 未設定 Cloudinary 或備份失敗 | 第 8 章設定 Cloudinary，再對該粉專用「強制更新抓取」重跑 |
| 重複抓取 | 正常 | 系統以 adArchiveID 去重，不會重複寫入 |
| 切換頁面任務中斷 | 不會 | 爬蟲在後端背景執行，切換頁面不影響 |
| 所有帳號額度用完 | Apify 免費額度不足 | 註冊新 Apify 帳號，在設定頁面新增 Token。帳號沒綁信用卡不會被收費 |
| `PSSecurityException` | Windows PowerShell 執行原則 | 執行 1.3 節指令 |
| Render Build 失敗 | 環境變數未填或 Build Command 錯 | 到 Events 查看紅色錯誤訊息 |
| Render 網站開啟一片空白 | Build Command 未含 `npm run build` | 回 6.6 節檢查 |
| Render 每次打開都要等 30 秒 | 免費方案休眠 | 正常現象，付費 Starter 方案可關閉休眠 |

---

## 10. 進階開發

若要修改功能、擴充資料表、或讓 AI 協助你重建一份一模一樣的系統，
請閱讀 [`SKILL.md`](./SKILL.md) 與 [`docs/prompt.md`](./docs/prompt.md)，
裡面是完整技術規格與提示詞範本。

---

## 11. 授權

MIT License，詳見 [LICENSE](./LICENSE) 檔案。

本系統不附帶任何保證，使用者自負抓取 Facebook 廣告檔案庫的合規風險。
Meta Ad Library 屬公開資料，依 Meta 服務條款使用即可。
