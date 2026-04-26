import { ApifyClient } from 'apify-client';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { decrypt } from '../utils/crypto.js';
import { updateJob } from '../jobs/jobManager.js';
import { applyAdFilters } from '../utils/adFilters.js';
import {
  createFanPage,
  getFanPage,
  getExistingAdArchiveIds,
  insertAds,
  upsertAds,
  updateFanPage,
  getNextAvailableToken,
  recordApifyUsage,
  getActiveAdsByFanPage,
  markAdsInactive,
  getBackedUpArchiveIds,
} from './database.js';
import { backupAdsMedia, buildFanPageSlug } from './cloudinaryBackup.js';

/**
 * 取得 Apify Client。
 * 優先從資料庫取可用 Token（多帳號輪替），
 * 如果資料庫沒有帳號，fallback 到 .env 的 APIFY_TOKEN。
 */
async function getClientWithAccount(excludeIds = new Set()) {
  const account = await getNextAvailableToken(excludeIds);

  if (account) {
    logger.info(`Using Apify account: ${account.label} (usage: $${account.monthly_usage}/$${account.monthly_limit})`);
    return {
      client: new ApifyClient({ token: decrypt(account.token) }),
      accountId: account.id,
    };
  }

  // Fallback 到 .env 的 Token
  if (config.apifyToken) {
    logger.info('No available DB accounts, using .env APIFY_TOKEN');
    return {
      client: new ApifyClient({ token: config.apifyToken }),
      accountId: null,
    };
  }

  throw new Error('沒有可用的 Apify 帳號。所有帳號額度已用完，或尚未新增任何帳號。');
}

function extractMediaUrls(item) {
  // 分類收集：images 優先、videos 其次。
  // 理由：前端縮圖用 <img src={media_urls[0]} />，若 media_urls[0] 是影片檔 URL（.mp4）
  // 會直接 onError 變空白。強制讓 images 在陣列前段。
  const imageUrls = [];
  const videoUrls = [];
  const snapshot = item.snapshot || {};

  // 新 actor（curious_coder）：頂層 images / videos 陣列
  if (item.images && Array.isArray(item.images)) {
    for (const img of item.images) {
      const url = typeof img === 'string' ? img : (img.originalImageUrl || img.original_image_url || img.resizedImageUrl || img.url);
      if (url) imageUrls.push(url);
    }
  }
  if (item.videos && Array.isArray(item.videos)) {
    for (const v of item.videos) {
      // 影片項目可能同時帶 preview image（靜態封面）與 video_hd_url
      // 把封面圖放 imageUrls（作為縮圖）、影片本體放 videoUrls
      if (typeof v === 'object' && v !== null) {
        const previewImg = v.video_preview_image_url || v.videoPreviewImageUrl || v.preview_image_url || v.previewImageUrl;
        if (previewImg) imageUrls.push(previewImg);
      }
      const url = typeof v === 'string' ? v : (v.video_hd_url || v.videoHdUrl || v.video_sd_url || v.videoSdUrl || v.url);
      if (url) videoUrls.push(url);
    }
  }

  // 舊 actor（apify）：snapshot 內的 cards / images / videos
  if (snapshot.cards && snapshot.cards.length > 0) {
    for (const card of snapshot.cards) {
      if (card.originalImageUrl) imageUrls.push(card.originalImageUrl);
      else if (card.resizedImageUrl) imageUrls.push(card.resizedImageUrl);
      if (card.videoHdUrl) videoUrls.push(card.videoHdUrl);
      else if (card.videoSdUrl) videoUrls.push(card.videoSdUrl);
    }
  }
  if (snapshot.videos && snapshot.videos.length > 0) {
    for (const v of snapshot.videos) {
      const previewImg = v.video_preview_image_url || v.videoPreviewImageUrl;
      if (previewImg) imageUrls.push(previewImg);
      const url = v.video_hd_url || v.videoHdUrl || v.video_sd_url || v.videoSdUrl;
      if (url) videoUrls.push(url);
    }
  }
  if (snapshot.images && snapshot.images.length > 0) {
    for (const img of snapshot.images) {
      const url = img.originalImageUrl || img.original_image_url || img.resizedImageUrl;
      if (url) imageUrls.push(url);
    }
  }

  // images 在前、videos 在後，整體去重
  return [...new Set([...imageUrls, ...videoUrls])];
}

function detectFormat(item) {
  // 新 actor：頂層 adType / mediaType
  const adType = (item.adType || item.ad_type || '').toUpperCase();
  if (adType === 'VIDEO') return 'video';
  if (adType === 'CAROUSEL') return 'carousel';
  if (adType === 'IMAGE') return 'image';

  // 舊 actor：snapshot.displayFormat
  const df = (item.snapshot && item.snapshot.displayFormat) || '';
  if (df === 'VIDEO') return 'video';
  if (df === 'CAROUSEL') return 'carousel';
  if (df === 'IMAGE') return 'image';
  if (df === 'DCO' || df === 'DPA') {
    const cards = (item.snapshot && item.snapshot.cards) || [];
    if (cards.length > 1) return 'carousel';
    if (cards.some((c) => c.videoHdUrl || c.videoSdUrl)) return 'video';
    return 'image';
  }

  // 從素材推斷
  if (item.videos && item.videos.length > 0) return 'video';
  if (item.images && item.images.length > 1) return 'carousel';
  return 'image';
}

function formatDate(isoDate, unixTimestamp) {
  // 第一參數可能是字串（ISO 或 'YYYY-MM-DD HH:MM:SS'）、number（Unix 秒）、
  // Date 物件、或其他型別。一律走 try-catch，失敗回 null，絕不崩潰。
  try {
    if (isoDate !== undefined && isoDate !== null && isoDate !== '') {
      if (typeof isoDate === 'string') return isoDate.substring(0, 10);
      if (typeof isoDate === 'number') {
        // curious_coder 回傳 Unix 秒
        return new Date(isoDate * 1000).toISOString().substring(0, 10);
      }
      if (isoDate instanceof Date) {
        return isoDate.toISOString().substring(0, 10);
      }
      // 其他型別（物件、array 等）→ 試著 String() 再切，仍失敗則繼續 fallback 到 unixTimestamp
      const coerced = String(isoDate);
      if (/^\d{4}-\d{2}-\d{2}/.test(coerced)) return coerced.substring(0, 10);
    }
    if (unixTimestamp !== undefined && unixTimestamp !== null) {
      if (typeof unixTimestamp === 'number') {
        return new Date(unixTimestamp * 1000).toISOString().substring(0, 10);
      }
      if (typeof unixTimestamp === 'string') return unixTimestamp.substring(0, 10);
    }
  } catch (_e) {
    // 任何意外型別或值都 fallback 到 null，不讓整個 pipeline 崩潰
  }
  return null;
}

function isTemplatePlaceholder(text) {
  return !text || text.includes('{{') || text.includes('}}');
}

/**
 * 相容兩種 actor 的回傳格式：
 * - apify/facebook-ads-scraper（舊）：資料在 item.snapshot 內
 * - curious_coder/facebook-ads-library-scraper（新）：資料在頂層欄位
 */
function mapApifyItem(item, fanPageId) {
  const snapshot = item.snapshot || {};
  const cards = snapshot.cards || [];

  // ===== 文案 =====
  let body = '';
  // 新 actor：頂層 body / adBody / ad_body
  const directBody = item.body || item.adBody || item.ad_body || item.adCreativeBody;
  if (directBody && !isTemplatePlaceholder(directBody)) {
    body = typeof directBody === 'string' ? directBody : (directBody.text || '');
  }
  // 舊 actor：snapshot.body.text
  if (!body) {
    const snapshotBody = snapshot.body && snapshot.body.text;
    if (snapshotBody && !isTemplatePlaceholder(snapshotBody)) body = snapshotBody;
  }
  // cards fallback
  if (!body && cards.length > 0) {
    const cardBodies = [...new Set(cards.map((c) => c.body).filter((b) => b && !isTemplatePlaceholder(b)))];
    body = cardBodies.join('\n\n---\n\n');
  }

  // ===== 連結標題 =====
  let linkTitle = item.title || item.adCreativeLinkTitle || item.linkTitle || '';
  if (!linkTitle && snapshot.title && !isTemplatePlaceholder(snapshot.title)) linkTitle = snapshot.title;
  if (!linkTitle && cards.length > 0) {
    const titles = [...new Set(cards.map((c) => c.title).filter((t) => t && !isTemplatePlaceholder(t)))];
    linkTitle = titles.join(' | ');
  }
  if (isTemplatePlaceholder(linkTitle)) linkTitle = '';

  // ===== 連結描述 =====
  let linkDesc = item.linkDescription || item.adCreativeLinkDescription || '';
  if (!linkDesc && snapshot.linkDescription && !isTemplatePlaceholder(snapshot.linkDescription)) linkDesc = snapshot.linkDescription;
  if (!linkDesc && cards.length > 0) {
    const descs = [...new Set(cards.map((c) => c.linkDescription).filter((d) => d && !isTemplatePlaceholder(d)))];
    linkDesc = descs[0] || '';
  }
  if (isTemplatePlaceholder(linkDesc)) linkDesc = '';

  // ===== CTA =====
  const ctaText = item.ctaText || item.cta_text || item.callToActionType
    || snapshot.ctaText || snapshot.cta_text
    || (cards.length > 0 && (cards[0].ctaText || cards[0].cta_text))
    || '';

  // ===== 顯示網址 =====
  const displayUrl = item.displayLink || item.linkUrl || item.link_url || item.websiteUrl
    || snapshot.displayLink || snapshot.display_link || snapshot.linkUrl
    || (cards.length > 0 && (cards[0].linkUrl || cards[0].link_url))
    || '';

  // ===== 廣告 ID =====
  // curious_coder 可能用 ad_archive_id（snake_case）、archiveID、adArchiveID
  // 舊 actor 用 adArchiveID
  const adArchiveId = String(
    item.adArchiveID || item.adArchiveId || item.ad_archive_id
    || item.archiveID || item.archiveId || item.archive_id
    || item.adId || item.id || item.ad_id
    || `unknown_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );

  // ===== 粉專名稱 =====
  const pageName = item.pageName || item.page_name
    || snapshot.pageName
    || (item.pageInfo && item.pageInfo.page && item.pageInfo.page.name)
    || '';

  // ===== 日期 =====
  const startDate = formatDate(
    item.startDateFormatted || item.startDate || item.start_date || item.adDeliveryStartTime,
    null
  ) || formatDate(null, item.startDate);

  const endDate = formatDate(
    item.endDateFormatted || item.endDate || item.end_date || item.adDeliveryStopTime,
    null
  ) || formatDate(null, item.endDate);

  // ===== 活躍狀態 =====
  const isActive = item.isActive ?? item.is_active
    ?? (item.adDeliveryStopTime ? false : true);

  // ===== 投放平台 =====
  const platforms = item.publisherPlatform || item.publisher_platforms
    || item.publisherPlatforms || [];

  const mediaUrls = extractMediaUrls(item);

  // 僅包含本次 run 拿得到的欄位；不預填 backup_urls，避免 upsert 把 DB 既有 Cloudinary URL 蓋掉。
  // 若本次 extractMediaUrls 回空陣列（actor 未回 images/videos），也不寫 media_urls，保留 DB 現值。
  const payload = {
    fan_page_id: fanPageId,
    ad_archive_id: adArchiveId,
    page_name: pageName,
    ad_body: body,
    ad_link_title: linkTitle,
    ad_link_description: linkDesc,
    cta_text: ctaText,
    display_url: displayUrl,
    ad_url: `https://www.facebook.com/ads/library/?id=${adArchiveId}`,
    format: detectFormat(item),
    start_date: startDate,
    end_date: endDate,
    is_active: isActive,
    publisher_platforms: Array.isArray(platforms) ? platforms : [],
  };
  if (mediaUrls.length > 0) {
    payload.media_urls = mediaUrls;
  }
  return payload;
}

/**
 * 組 Meta Ad Library 查詢 URL（Apify actor 要求的輸入格式）
 */
/**
 * 從任意形式的粉專 URL 嘗試提取純數字 Page ID：
 *   - https://www.facebook.com/profile.php?id=1234567890123456
 *   - https://www.facebook.com/pages/xxx/123456789
 *   - https://www.facebook.com/ads/library/?...&view_all_page_id=123
 */
/**
 * 從任意形式的粉專相關 URL 提取 Ad Library 用的 page ID。
 * 注意：profile.php?id=XXX 的 XXX 是 user/profile ID，並非 Ad Library 的 view_all_page_id；
 *       兩者可能不同。這裡僅返回 URL 內能直接取到的數字，無法保證是正確的 page ID。
 * 優先順序：view_all_page_id（Ad Library 專用）→ /pages/xxx/123 → profile.php?id= → 其他數字
 */
function extractNumericIdFromUrl(url) {
  const s = String(url || '');
  const m1 = s.match(/[?&]view_all_page_id=(\d+)/);
  if (m1) return { id: m1[1], source: 'view_all_page_id' };
  const m2 = s.match(/\/pages\/[^/]+\/(\d+)/);
  if (m2) return { id: m2[1], source: 'pages_path' };
  const m3 = s.match(/[?&]id=(\d+)/);
  if (m3) return { id: m3[1], source: 'profile_id' };
  const m4 = s.match(/\/(\d{8,})(?:\/?|$)/);
  if (m4) return { id: m4[1], source: 'path_numeric' };
  return null;
}

/**
 * 組 Ad Library URL — 對齊「資訊透明度」入口的格式（實測 curious_coder 能抓）
 *   必要參數：active_status / ad_type / country=ALL / source=page-transparency-widget
 *            / view_all_page_id / search_type=page / media_type=all
 * 注意：不要加 is_targeted_country=false；加了反而抓 0 筆。
 */
function buildAdLibraryUrl(pageId, activeStatus = 'all') {
  return `https://www.facebook.com/ads/library/?active_status=${activeStatus}`
    + `&ad_type=all&country=ALL`
    + `&source=page-transparency-widget`
    + `&view_all_page_id=${pageId}`
    + `&search_type=page&media_type=all`;
}

/**
 * 加強版 Ad Library URL — 帶 sort_data[mode]=total_impressions。
 * 實測某些粉專：乾淨版只回少量舊廣告，此加強版會回最新現役廣告。
 * actor 對此 URL 會有多次重試，但最終會成功。兩個 URL 同時送讓 actor 合併 dataset。
 */
function buildAdLibraryUrlWithSort(pageId, activeStatus = 'all') {
  return `https://www.facebook.com/ads/library/?active_status=${activeStatus}`
    + `&ad_type=all&country=ALL`
    + `&is_targeted_country=false`
    + `&media_type=all`
    + `&search_type=page`
    + `&sort_data[mode]=total_impressions&sort_data[direction]=desc`
    + `&source=page-transparency-widget`
    + `&view_all_page_id=${pageId}`;
}

/**
 * [已停用] 原本從 FB HTML 抓 view_all_page_id，但實測 curious_coder actor 直接吃
 * profile.php URL 與 Ad Library URL 都能正常抓廣告，不需要前置解析。保留函式但不再呼叫。
 */
// eslint-disable-next-line no-unused-vars
async function resolveViewAllPageIdFromProfile(profileUrl) {
  const s = String(profileUrl || '');
  const profileIdMatch = s.match(/[?&]id=(\d+)/) || s.match(/\/(\d{8,})(?:\/?|$)/);
  const profileId = profileIdMatch ? profileIdMatch[1] : null;

  // 候選 URL：桌機版、mobile 版、pg about、公開帳號頁
  const urls = [s];
  if (profileId) {
    urls.push(
      `https://mbasic.facebook.com/profile.php?id=${profileId}`,
      `https://m.facebook.com/profile.php?id=${profileId}`,
      `https://www.facebook.com/${profileId}`,
    );
  }

  // 多個 User-Agent：桌機 Chrome、iOS Safari、Googlebot
  const userAgents = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  ];

  for (const url of urls) {
    for (const ua of userAgents) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': ua,
            'Accept-Language': 'en-US,en;q=0.9',
            'Accept': 'text/html,application/xhtml+xml',
          },
          redirect: 'follow',
        });
        if (!res.ok) continue;
        const html = await res.text();
        // 尋找 view_all_page_id=XXXXXX（可能出現在 page-transparency-widget 相關 anchor）
        const m = html.match(/view_all_page_id=(\d+)/);
        if (m) return m[1];
        // 備援：從 JSON embedded 的 "pageID":"XXX" 抓
        const m2 = html.match(/"pageID"\s*:\s*"(\d+)"/);
        if (m2) return m2[1];
        // 備援：entity_id
        const m3 = html.match(/"entity_id"\s*:\s*"(\d+)"/);
        if (m3) return m3[1];
      } catch {
        // ignore；下一個組合
      }
    }
  }
  return null;
}

/**
 * 嘗試從自訂短網址（facebook.com/Citylove99）的 HTML 抓出 profile id。
 * FB 對 bot 封鎖嚴格，命中率不穩；失敗回 null。
 */
async function resolveIdFromVanityUrl(vanityUrl) {
  const userAgents = [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  ];
  for (const ua of userAgents) {
    try {
      const res = await fetch(vanityUrl, {
        headers: { 'User-Agent': ua, 'Accept-Language': 'en-US,en;q=0.9', 'Accept': 'text/html' },
        redirect: 'follow',
      });
      if (!res.ok) continue;
      const html = await res.text();
      // 候選 regex：page id / entity_id / profile_id / "pageID"
      const candidates = [
        /"pageID"\s*:\s*"(\d+)"/,
        /"entity_id"\s*:\s*"(\d+)"/,
        /"delegate_page"[^}]*"id"\s*:\s*"(\d+)"/,
        /fb:\/\/page\/\?id=(\d+)/,
        /view_all_page_id=(\d+)/,
      ];
      for (const re of candidates) {
        const m = html.match(re);
        if (m) return m[1];
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * 決定送給 actor 的單一 URL。
 * 關鍵發現：profile.php URL 直接送給 actor，遇到部分粉專會被判 "Page is private"
 * （actor 先 fetch profile 頁判斷狀態，FB 對 bot 回 private，actor 提早放棄）。
 * 解決：**只要能抽出數字 id，一律轉成 Ad Library URL**，避開 actor 對 profile 頁的預檢。
 *
 *   1. 純數字 → 組 Ad Library URL
 *   2. Ad Library URL → 清掉 sort_data / is_targeted_country 等會造成 redirect 爆炸的參數，重組乾淨 URL
 *   3. profile.php?id=X → 取出 X，組 Ad Library URL（繞過 private 預檢）
 *   4. 自訂短網址（facebook.com/Citylove99）→ fetch HTML 嘗試拿 profile id；拿到就轉 Ad Library URL
 *   5. 其他 → 原樣送
 */
async function buildTargetUrl(pageIdOrUrl, { activeStatus = 'all' } = {}) {
  const input = String(pageIdOrUrl || '').trim();

  // Helper：只要有 pageId，就回一組雙 URL（乾淨版 + sort_data 版）。
  // 實測此 actor 對同 page id 的兩種 URL 會吐不同批資料，合併後得到完整 14 筆。
  const dualUrls = (pid) => [
    buildAdLibraryUrl(pid, activeStatus),
    buildAdLibraryUrlWithSort(pid, activeStatus),
  ];

  // 1. 純數字
  if (/^\d+$/.test(input)) {
    return {
      urls: dualUrls(input),
      resolvedPageId: input,
      resolveSource: 'numeric_input',
    };
  }

  // 2. Ad Library URL — 只要能抽出 view_all_page_id，重組乾淨 URL（避免 sort_data 造成 redirect loop）
  if (input.includes('/ads/library/')) {
    const parsed = extractNumericIdFromUrl(input);
    if (parsed?.id) {
      return {
        urls: dualUrls(parsed.id),
        resolvedPageId: parsed.id,
        resolveSource: 'ad_library_url_normalized',
      };
    }
    // 無 view_all_page_id 的 Ad Library URL（例如搜尋結果）→ 原樣送
    return { urls: [input], resolvedPageId: null, resolveSource: 'ad_library_passthrough' };
  }

  // 3. profile.php / 含數字 id 的 FB URL → 抽出 id 組 Ad Library URL
  //    這步繞過 curious_coder 對 profile 頁的 private 預檢
  const parsed = extractNumericIdFromUrl(input);
  if (parsed?.id && (parsed.source === 'profile_id' || parsed.source === 'pages_path' || parsed.source === 'path_numeric')) {
    return {
      urls: dualUrls(parsed.id),
      resolvedPageId: parsed.id,
      resolveSource: `${parsed.source}_to_ad_library`,
    };
  }

  // 4. 自訂短網址（facebook.com/Citylove99）→ fetch HTML 找 page id
  const isVanityUrl = /facebook\.com\/[A-Za-z][A-Za-z0-9._-]*\/?$/i.test(input) && !input.includes('/ads/');
  if (isVanityUrl) {
    const resolvedId = await resolveIdFromVanityUrl(input);
    if (resolvedId) {
      return {
        urls: dualUrls(resolvedId),
        resolvedPageId: resolvedId,
        resolveSource: 'vanity_url_resolved',
      };
    }
    // 解析失敗 → 仍然原樣送（actor 可能自行處理），但標記讓前端知道
    return {
      urls: [input],
      resolvedPageId: null,
      resolveSource: 'vanity_url_unresolved',
    };
  }

  // 5. 其他 — 原樣送
  return {
    urls: [input],
    resolvedPageId: parsed?.id || null,
    resolveSource: parsed?.source || 'passthrough',
  };
}

/**
 * 單一粉專的爬蟲管線
 */
async function scrapeSinglePage(jobId, pageUrl, fanPageId, apifyClient, accountId, options = {}) {
  const { startDate, endDate, numericPageId, country = 'ALL', activeStatus = 'all' } = options;
  const pageDebug = { pageUrl, rawCount: 0, afterDateFilter: 0, emptyCount: 0, removedCount: 0, finalCount: 0, runUrl: null };

  updateJob(jobId, { status: 'scraping', progress: `抓取 ${pageUrl}` });

  // 規則：只要能抽出純數字 id，一律組成 Ad Library URL 送給 actor。
  // 避免 curious_coder actor 對 profile.php URL 做「Page is private」預檢而提早失敗。
  // 自訂短網址會嘗試 fetch HTML 抓 page id（async）
  const built = numericPageId
    ? await buildTargetUrl(numericPageId, { activeStatus })
    : await buildTargetUrl(pageUrl, { activeStatus });
  logger.info(`[${jobId}] buildTargetUrl: source=${built.resolveSource}, pageId=${built.resolvedPageId}, urls=${built.urls.length}`);
  for (const u of built.urls) logger.info(`[${jobId}]   → ${u}`);

  const targetUrls = built.urls;
  const targetUrl = targetUrls[0]; // 兼容下方 log
  pageDebug.targetUrls = targetUrls;
  pageDebug.resolvedPageId = built.resolvedPageId;
  pageDebug.resolveSource = built.resolveSource;

  // 來源可信任時（view_all_page_id 直取、或自訂短網址 HTML 解析出），寫回資料庫
  const trustedSources = new Set([
    'view_all_page_id',
    'ad_library_url_normalized',
    'vanity_url_resolved',
  ]);
  if (
    built.resolvedPageId
    && built.resolvedPageId !== numericPageId
    && trustedSources.has(built.resolveSource)
  ) {
    pageDebug.pageIdUpdated = { from: numericPageId || null, to: built.resolvedPageId };
    try {
      await updateFanPage(fanPageId, { numeric_page_id: built.resolvedPageId });
      logger.info(`[${jobId}] Updated numeric_page_id: ${numericPageId || 'null'} → ${built.resolvedPageId}`);
    } catch (err) {
      logger.warn(`[${jobId}] Failed to update numeric_page_id: ${err.message}`);
    }
  }

  // curious_coder/facebook-ads-library-scraper 吃 urls: [{url}]
  // 舊 actor apify/facebook-ads-scraper 吃 startUrls
  const actorId = String(config.apifyActorId || '');
  const isCuriousCoder = actorId.includes('curious_coder');

  const input = isCuriousCoder
    ? {
        // curious_coder/facebook-ads-library-scraper 必要參數
        // 雙 URL 策略：同一 page id 同時送乾淨版與 sort_data 版，合併 dataset 取得完整廣告集
        // （實測：乾淨版只回舊廣告，sort_data 版才回現役新廣告）
        //
        // scrapeAdDetails: true → 每筆 ad 會額外進 snapshot 拿素材 URL（images/videos）
        //   false 只回 metadata，dataset 不含 images/videos 欄位 → 前端圖片全空白
        //   成本：多約 2x compute units，但沒有其他取素材的替代方案
        urls: targetUrls.map((u) => ({ url: u })),
        count: 200,
        scrapeAdDetails: true,
        'scrapePageAds.activeStatus': activeStatus,
        'scrapePageAds.countryCode': country || 'ALL',
        'scrapePageAds.sortBy': 'impressions_desc',
        'scrapePageAds.period': '',
      }
    : {
        startUrls: targetUrls.map((u) => ({ url: u })),
        count: 200,
        scrapeAdDetails: true,
        'scrapePageAds.activeStatus': activeStatus,
      };

  logger.info(`[${jobId}] Calling Apify actor ${config.apifyActorId} with URL: ${targetUrl}`);
  logger.info(`[${jobId}] Actor input: ${JSON.stringify(input)}`);

  // 啟動 Apify actor（非阻塞），後續輪詢狀態，讓前端可看到即時進度
  // timeoutSecs：Apify 端硬上限（10 分鐘），超時會被 Apify 自己標 TIMED-OUT
  // 前提：單一粉專的廣告量有限，10 分鐘抓不完就是 actor 卡住或被 FB 限速
  const APIFY_RUN_TIMEOUT_SEC = 600;
  const runHandle = await apifyClient.actor(config.apifyActorId).start(input, {
    maxItems: 200,
    timeout: APIFY_RUN_TIMEOUT_SEC,
  });
  const runId = runHandle.id;
  const runUrl = runId ? `https://console.apify.com/actors/runs/${runId}` : null;
  pageDebug.runUrl = runUrl;
  pageDebug.actorId = config.apifyActorId;

  updateJob(jobId, {
    status: 'scraping',
    stage: 'scraping',
    progress: `Apify 啟動中：${pageUrl}`,
  });

  // 輪詢 run 狀態直到結束，期間每 5 秒更新一次心跳與抓取筆數
  // Server 端 watchdog：總輪詢時間超過 12 分鐘（Apify 端 10 分鐘 + 緩衝 2 分鐘）主動 abort
  // 避免 Apify 端 timeout 參數失效或 SDK 無回應時，server 一直空轉
  const WATCHDOG_MS = 12 * 60 * 1000;
  const pollStartedAt = Date.now();
  let run;
  const runClient = apifyClient.run(runId);
  while (true) {
    run = await runClient.get();
    const status = run?.status;

    // 嘗試即時取得已抓取筆數（啟動初期可能為 0）
    let itemsSoFar = 0;
    try {
      const info = await apifyClient.dataset(run.defaultDatasetId).get();
      itemsSoFar = info?.itemCount ?? 0;
    } catch (_e) {
      // ignore — dataset 尚未建立
    }

    updateJob(jobId, {
      status: 'scraping',
      stage: 'scraping',
      itemsFetched: itemsSoFar,
      progress: `Apify ${status}（已抓 ${itemsSoFar} 筆）：${pageUrl}`,
    });

    if (status === 'SUCCEEDED' || status === 'FAILED' || status === 'ABORTED' || status === 'TIMED-OUT' || status === 'TIMED_OUT') {
      break;
    }

    // Watchdog：超過上限主動 abort，拋錯由上層決定後續
    if (Date.now() - pollStartedAt > WATCHDOG_MS) {
      logger.warn(`[${jobId}] Apify run exceeded ${WATCHDOG_MS / 1000}s watchdog, aborting: ${runUrl}`);
      try { await runClient.abort(); } catch (_e) { /* ignore */ }
      throw new Error(`Apify run watchdog timeout（${WATCHDOG_MS / 1000}s）: ${runUrl || runId}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 5000));
  }

  if (run.status !== 'SUCCEEDED') {
    throw new Error(`Apify run ${run.status}: ${runUrl || runId}`);
  }

  // 暴露 build 與 input 給 debug，方便跟 Apify console 手測比對
  pageDebug.actorBuildId = run.buildId || run.buildNumber || null;
  pageDebug.actorInput = input;

  const { items: rawItems } = await apifyClient.dataset(run.defaultDatasetId).listItems();
  // dataset 實際筆數（未經我方過濾）— 拿來判斷是 actor 吐少還是我方過濾掉
  try {
    const ds = await apifyClient.dataset(run.defaultDatasetId).get();
    pageDebug.datasetItemCount = ds?.itemCount ?? null;
  } catch (_e) {
    pageDebug.datasetItemCount = null;
  }

  // 過濾純錯誤 payload（actor 回報某 URL 失敗時會產出 { url, error, errorDescription }）
  const errorItems = [];
  const filteredItems = rawItems.filter((it) => {
    if (!it || typeof it !== 'object') return false;
    const looksLikeError = (it.error || it.errorDescription) && !(it.adArchiveID || it.adArchiveId || it.id || it.adId);
    if (looksLikeError) {
      errorItems.push({
        url: it.url || null,
        error: it.error || null,
        errorDescription: it.errorDescription || null,
      });
      return false;
    }
    return true;
  });

  // 暴露每個 URL 的個別狀態：哪些成功、哪些回 Ads not found
  pageDebug.urlResults = targetUrls.map((u) => {
    const err = errorItems.find((e) => e.url === u);
    const hits = filteredItems.filter((it) => {
      // 新 actor 回傳欄位不含原始 URL，用 page id 粗略對應
      return true;
    }).length;
    return {
      url: u,
      status: err ? `error: ${err.error || err.errorDescription}` : (hits > 0 ? `ok (${hits} items in pool)` : 'no error but no items attributed'),
    };
  });
  pageDebug.totalUrlsQueried = targetUrls.length;
  pageDebug.totalRawItems = rawItems.length;
  pageDebug.totalErrorPayloads = errorItems.length;

  // 去重：支援多種 id 欄位名稱（curious_coder 用 snake_case，舊 actor 用 camelCase）
  // 若完全沒有 id，仍保留該 payload（用 index 當暫用 id 避免被誤丟）
  const seenIds = new Set();
  const items = [];
  const allIds = []; // debug 用：列出所有 ad_archive_id 看兩個 URL 回的是否完全重複
  let unknownCounter = 0;
  for (const it of filteredItems) {
    const rawId = it.adArchiveID || it.adArchiveId || it.ad_archive_id
      || it.archiveID || it.archiveId || it.archive_id
      || it.id || it.adId || it.ad_id;
    const id = rawId ? String(rawId) : `__no_id_${unknownCounter++}`;
    allIds.push(id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    items.push(it);
  }
  pageDebug.allRawIds = allIds; // 全部 14 筆的 id
  pageDebug.uniqueIds = [...seenIds]; // 去重後的 id

  pageDebug.rawCount = items.length;
  pageDebug.rawCountBeforeDedup = filteredItems.length;
  pageDebug.errorItemCount = rawItems.length - filteredItems.length;
  updateJob(jobId, { itemsFetched: items.length });

  // 若所有回傳都是錯誤 payload，把錯誤訊息放進 pageDebug 主結構顯示
  if (items.length === 0 && rawItems.length > 0) {
    const first = rawItems[0];
    pageDebug.actorError = {
      error: first.error || null,
      errorDescription: first.errorDescription || null,
      url: first.url || null,
    };
  }

  // 把首筆的 keys 與關鍵欄位值存入 debug（items 過濾錯誤後可能為空，fallback 用 rawItems[0]）
  if (rawItems.length > 0) {
    const first = (items.length > 0 ? items[0] : rawItems[0]) || {};
    const snapshot = first.snapshot || {};
    pageDebug.sampleKeys = Object.keys(first).slice(0, 30);
    pageDebug.sampleSnapshotKeys = Object.keys(snapshot).slice(0, 30);

    // actor 回錯誤時（top keys 含 error / errorDescription），把錯誤訊息抓出來
    if (first.error || first.errorDescription) {
      pageDebug.actorError = {
        error: first.error || null,
        errorDescription: first.errorDescription || null,
        url: first.url || null,
      };
    }

    pageDebug.sampleFirst = {
      adArchiveID: first.adArchiveID || first.adArchiveId || first.ad_archive_id
        || first.archiveID || first.archiveId || first.archive_id
        || first.adId || first.id || null,
      pageName: first.pageName || first.page_name || snapshot.pageName || null,
      pageID: first.pageID || first.pageId || first.page_id || null,
      adType: first.adType || first.ad_type || null,
      body: (first.body || first.adBody || first.ad_body || (snapshot.body && snapshot.body.text) || '').toString().slice(0, 80),
      hasImages: Array.isArray(first.images) ? first.images.length : (Array.isArray(snapshot.images) ? snapshot.images.length : 0),
      hasVideos: Array.isArray(first.videos) ? first.videos.length : (Array.isArray(snapshot.videos) ? snapshot.videos.length : 0),
      hasCards: Array.isArray(snapshot.cards) ? snapshot.cards.length : 0,
      isActive: first.isActive ?? first.is_active ?? null,
    };
  }

  if (accountId && run.stats && run.stats.computeUnits) {
    const cost = run.stats.computeUnits * 0.4;
    await recordApifyUsage(accountId, cost);
  }
  logger.info(`[${jobId}] Apify returned ${items.length} ads for ${pageUrl} (run: ${pageDebug.runUrl})`);

  // 時間段篩選
  let filtered = items;
  if (startDate || endDate) {
    filtered = items.filter((item) => {
      const adStart = formatDate(item.startDateFormatted, item.startDate);
      if (!adStart) return true;
      if (startDate && adStart < startDate) return false;
      if (endDate && adStart > endDate) return false;
      return true;
    });
    logger.info(`[${jobId}] After date filter: ${filtered.length} ads (${startDate} ~ ${endDate})`);
  }
  pageDebug.afterDateFilter = filtered.length;

  // 映射 + 共用過濾器
  const mapped = filtered.map((item) => mapApifyItem(item, fanPageId));
  const { ads: nonEmpty, emptyCount, removedCount } = applyAdFilters(mapped);
  pageDebug.emptyCount = emptyCount;
  pageDebug.removedCount = removedCount;
  pageDebug.finalCount = nonEmpty.length;

  // 診斷：統計本次 run 實際拿到 media_urls 的比例，判斷 actor snapshot 是否正常
  const withMedia = nonEmpty.filter((a) => Array.isArray(a.media_urls) && a.media_urls.length > 0).length;
  pageDebug.adsWithMedia = withMedia;
  pageDebug.adsWithoutMedia = nonEmpty.length - withMedia;
  logger.info(`[${jobId}] Media coverage: ${withMedia}/${nonEmpty.length} ads have media_urls`);

  if (nonEmpty.length > 0 && withMedia === 0) {
    logger.warn(`[${jobId}] ⚠ 0 ads have media_urls — actor snapshot 可能失效（檢查 scrapeAdDetails 或 actor quota）`);
  }

  if (emptyCount + removedCount > 0) {
    logger.info(`[${jobId}] Filtered out ${emptyCount} empty, ${removedCount} removed ads`);
  }

  // forceUpdate 模式：全部 upsert，不去重
  if (options.forceUpdate) {
    updateJob(jobId, { status: 'deduplicating', stage: 'deduplicating', progress: `強制更新 ${nonEmpty.length} 筆` });
    if (nonEmpty.length > 0 && nonEmpty[0].page_name) {
      await updateFanPage(fanPageId, { page_name: nonEmpty[0].page_name });
    }
    return { mapped: nonEmpty, newAds: nonEmpty, forceUpdate: true, pageDebug };
  }

  // 一般模式：以 adArchiveID 去重
  updateJob(jobId, { status: 'deduplicating', stage: 'deduplicating', progress: `比對 ${nonEmpty.length} 筆` });
  const existingIds = await getExistingAdArchiveIds(fanPageId);
  const newAds = nonEmpty.filter((ad) => !existingIds.has(ad.ad_archive_id));
  logger.info(`[${jobId}] ${newAds.length} new, ${nonEmpty.length - newAds.length} duplicates`);

  if (nonEmpty.length > 0 && nonEmpty[0].page_name) {
    await updateFanPage(fanPageId, { page_name: nonEmpty[0].page_name });
  }

  return { mapped: nonEmpty, newAds, pageDebug };
}

/**
 * 啟動爬蟲管線（支援多粉專批次）
 */
export async function startScrapePipeline(jobId, pageUrls, options = {}) {
  const { startDate, endDate, forceUpdate, country, activeStatus } = options;

  const debug = {
    source: 'apify',
    pages: [],
  };

  let totalNew = 0;
  let totalDup = 0;
  let totalUpdated = 0;
  let totalScraped = 0;
  let totalMarkedInactive = 0;
  const allNewAds = [];

  // 任務初始化：設定總粉專數
  updateJob(jobId, {
    status: 'scraping',
    totalPages: pageUrls.length,
    currentIndex: 0,
    itemsFetched: 0,
    stage: 'scraping',
  });

  for (let i = 0; i < pageUrls.length; i++) {
    const pageUrl = pageUrls[i];

    updateJob(jobId, {
      status: 'scraping',
      stage: 'scraping',
      currentIndex: i + 1,
      totalPages: pageUrls.length,
      currentPageUrl: pageUrl,
      itemsFetched: 0,
      progress: `抓取中 (${i + 1}/${pageUrls.length}): ${pageUrl}`,
    });

    // 建立或取得粉專記錄
    const fanPage = await createFanPage(pageUrl, pageUrl);

    // 嘗試抓取，若帳號額度不足會自動換下一個帳號重試
    let mapped, newAds, pageDebug;
    const triedAccountIds = new Set();

    while (true) {
      const { client: apifyClient, accountId } = await getClientWithAccount(triedAccountIds);

      try {
        const result = await scrapeSinglePage(
          jobId, pageUrl, fanPage.id, apifyClient, accountId,
          {
            startDate,
            endDate,
            forceUpdate,
            numericPageId: fanPage.numeric_page_id,
            country: country || 'ALL',
            activeStatus: activeStatus || 'all',
          }
        );
        mapped = result.mapped;
        newAds = result.newAds;
        pageDebug = result.pageDebug;
        break; // 成功，跳出重試迴圈
      } catch (err) {
        const isQuotaError =
          err.message?.includes('quota') ||
          err.message?.includes('limit') ||
          err.message?.includes('billing') ||
          err.message?.includes('payment') ||
          err.statusCode === 402;

        if (isQuotaError && accountId) {
          logger.warn(`[${jobId}] Account ${accountId} quota exceeded, trying next account`);
          await recordApifyUsage(accountId, 999);
          triedAccountIds.add(accountId);
          continue;
        }

        // 非額度問題：記錄 debug 後拋出
        debug.pages.push({ pageUrl, error: err.message });
        throw err;
      }
    }

    debug.pages.push(pageDebug);
    totalScraped += mapped.length;

    if (forceUpdate) {
      // 強制更新模式：upsert 所有廣告
      if (newAds.length > 0) {
        updateJob(jobId, { status: 'writing', stage: 'writing', progress: `強制更新 ${newAds.length} 筆廣告（${i + 1}/${pageUrls.length}）` });
        const upserted = await upsertAds(newAds);
        totalUpdated += upserted.length;

        // upserted 回傳的是 DB 寫入後的完整 row（含 DB 現有的 media_urls / backup_urls），
        // 但若本次 run 有抓到新 media_urls，優先用新值給 Cloudinary 備份。
        for (let j = 0; j < upserted.length; j++) {
          if (Array.isArray(newAds[j].media_urls) && newAds[j].media_urls.length > 0) {
            upserted[j].media_urls = newAds[j].media_urls;
          }
          // 否則保留 upserted[j].media_urls（DB 現值）— 下游備份可跳過或用現值
        }
        allNewAds.push(...upserted);
      }
    } else {
      // 一般模式：只 insert 新廣告
      totalDup += mapped.length - newAds.length;

      if (newAds.length > 0) {
        updateJob(jobId, { status: 'writing', stage: 'writing', progress: `寫入 ${newAds.length} 筆新廣告（${i + 1}/${pageUrls.length}）` });
        const inserted = await insertAds(newAds);
        totalNew += inserted.length;

        for (let j = 0; j < inserted.length; j++) {
          if (Array.isArray(newAds[j].media_urls) && newAds[j].media_urls.length > 0) {
            inserted[j].media_urls = newAds[j].media_urls;
          }
        }
        allNewAds.push(...inserted);
      }
    }

    // ===== 活躍狀態差異比對 =====
    // 規則：只有當本次 scrape「至少回傳一筆」時才做 diff，避免 actor 失敗誤標全部 inactive。
    // mapped 是本次粉專 run 經過過濾後的全部廣告（含已存在 + 新），用來當「本次仍在投放的集合」。
    try {
      if (mapped && mapped.length > 0) {
        const returnedIds = new Set(mapped.map((a) => a.ad_archive_id));
        const currentActive = await getActiveAdsByFanPage(fanPage.id);
        const missing = currentActive.filter((a) => !returnedIds.has(a.ad_archive_id));
        if (missing.length > 0) {
          const today = new Date().toISOString().substring(0, 10);
          await markAdsInactive(missing.map((a) => a.id), today);
          logger.info(`[${jobId}] Marked ${missing.length} ads inactive (not returned this run)`);
          totalMarkedInactive += missing.length;
        }
      } else {
        logger.warn(`[${jobId}] Skip inactive diff: this run returned 0 ads for ${pageUrl}`);
      }
    } catch (diffErr) {
      logger.warn(`[${jobId}] Inactive diff failed: ${diffErr.message}`);
    }

    // 更新最後抓取時間
    await updateFanPage(fanPage.id, { last_scraped_at: new Date().toISOString() });
  }

  // Cloudinary 備份 — 按粉專分組
  //
  // 策略：
  // 1. 按 fan_page_id 分組（修正舊 bug：原本所有粉專素材都丟進 pageUrls[0] 的資料夾）
  // 2. 每組用粉專自己的 slug（例如 example_brand、profile_123456），從 page_url 或 numeric_page_id 解析
  // 3. forceUpdate=true → 全部送進 Cloudinary 強制覆寫（overwrite=true, invalidate=true）
  // 4. forceUpdate=false → 先以 (fan_page_id, ad_archive_id) 查 DB，
  //    已完整備份（backup_urls.length >= media_urls.length）的廣告**不重新上傳**,
  //    節省 Cloudinary 流量與時間。
  //
  // 最終資料夾結構：meta-ads/{example_brand|profile_XXX}/{YYYY-MM}/
  if (allNewAds.length > 0 && config.cloudinaryCloudName) {
    // Step 1：按 fan_page_id 分組
    const byFanPage = new Map();
    for (const ad of allNewAds) {
      if (!byFanPage.has(ad.fan_page_id)) byFanPage.set(ad.fan_page_id, []);
      byFanPage.get(ad.fan_page_id).push(ad);
    }

    let totalBackedUp = 0;
    let totalSkipped = 0;

    // Step 2：對每個粉專獨立處理（查資訊 → 產 slug → 去重 → 備份）
    for (const [fpId, adsOfThisPage] of byFanPage.entries()) {
      let fanPage;
      try {
        fanPage = await getFanPage(fpId);
      } catch (err) {
        logger.warn(`[${jobId}] getFanPage(${fpId}) failed: ${err.message}, skip backup for this page`);
        continue;
      }

      const fanPageSlug = buildFanPageSlug(fanPage.page_url, fanPage.numeric_page_id);

      // Step 3：非強制模式下，過濾已完整備份的廣告
      let toBackup = adsOfThisPage;
      if (!forceUpdate) {
        const archiveIds = adsOfThisPage.map((a) => a.ad_archive_id);
        const doneIds = new Set(await getBackedUpArchiveIds(fpId, archiveIds));
        toBackup = adsOfThisPage.filter((a) => !doneIds.has(a.ad_archive_id));
        const skipped = adsOfThisPage.length - toBackup.length;
        totalSkipped += skipped;
        if (skipped > 0) {
          logger.info(`[${jobId}] [${fanPageSlug}] Skipping ${skipped} already-backed-up ads, will backup ${toBackup.length}`);
        }
      }

      if (toBackup.length === 0) {
        logger.info(`[${jobId}] [${fanPageSlug}] Nothing to backup (all ${adsOfThisPage.length} ads already done)`);
        continue;
      }

      // Step 4：執行備份
      updateJob(jobId, {
        status: 'backing_up_media',
        stage: 'backing_up_media',
        progress: `備份 ${fanPageSlug}：${toBackup.length} 則${forceUpdate ? '（強制覆寫）' : ''}`,
      });

      const backedUp = await backupAdsMedia(toBackup, fanPageSlug, jobId, {
        forceOverwrite: !!forceUpdate,
      });
      totalBackedUp += backedUp;

      logger.info(`[${jobId}] [${fanPageSlug}] Backed up ${backedUp}/${toBackup.length} ads (forceOverwrite=${!!forceUpdate})`);
    }

    logger.info(`[${jobId}] Backup summary: ${totalBackedUp} backed up, ${totalSkipped} skipped, across ${byFanPage.size} fan pages`);
  }

  updateJob(jobId, {
    status: 'complete',
    progress: '完成',
    result: {
      total: totalScraped,
      newCount: totalNew,
      updatedCount: totalUpdated,
      duplicateCount: totalDup,
      markedInactiveCount: totalMarkedInactive,
      pagesScraped: pageUrls.length,
      forceUpdate: !!forceUpdate,
      source: 'apify',
      debug,
    },
  });
}
