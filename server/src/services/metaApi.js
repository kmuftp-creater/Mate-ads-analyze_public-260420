import { logger } from '../utils/logger.js';
import { decrypt } from '../utils/crypto.js';
import { updateJob } from '../jobs/jobManager.js';
import { config } from '../config/env.js';
import { safeFetch, META_ERROR_TYPES } from '../utils/httpRetry.js';
import { applyAdFilters } from '../utils/adFilters.js';
import {
  createFanPage,
  getExistingAdArchiveIds,
  insertAds,
  upsertAds,
  updateFanPage,
  getNextApiKey,
  markApiKeySuccess,
  markApiKeyFailed,
} from './database.js';

const GRAPH_API_VERSION = config.metaGraphVersion;
const FIELDS = [
  'id',
  'ad_creative_bodies',
  'ad_creative_link_titles',
  'ad_creative_link_descriptions',
  'ad_creative_link_captions',
  'ad_delivery_start_time',
  'ad_delivery_stop_time',
  'ad_snapshot_url',
  'page_id',
  'page_name',
  'publisher_platforms',
  'languages',
].join(',');

/**
 * 將字串陣列轉為 Meta API 要求的 URL-encoded 格式：['TW','US'] → %5B%27TW%27%2C%27US%27%5D
 */
function encodeCountries(countries) {
  const list = countries.map((c) => `'${c}'`).join(',');
  return encodeURIComponent(`[${list}]`);
}

/**
 * 從粉專 URL 提取 Page ID 或 username
 */
function extractPageIdFromUrl(pageUrl) {
  const match = pageUrl.match(/facebook\.com\/(?:profile\.php\?id=(\d+)|([^/?#]+))/);
  if (match) return match[1] || match[2];
  return pageUrl;
}

/**
 * 將 username 轉換為數字 Page ID。
 * 只保留穩定度最高的路徑：抓 HTML + 多種 regex。
 * 移除 oembed_page（權限過高、近兩年幾乎不可用）。
 */
async function resolveNumericPageId(pageIdOrUsername) {
  if (/^\d+$/.test(pageIdOrUsername)) return pageIdOrUsername;

  const urlVariants = [
    `https://m.facebook.com/${pageIdOrUsername}/`,
    `https://www.facebook.com/${pageIdOrUsername}/`,
    `https://touch.facebook.com/${pageIdOrUsername}/`,
  ];
  for (const fbUrl of urlVariants) {
    try {
      const res = await fetch(fbUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 12; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
      });
      if (!res.ok) continue;
      const html = await res.text();
      const patterns = [
        { regex: /fb:\/\/page\/(\d+)/, name: 'al:android:url' },
        { regex: /"pageID":"(\d+)"/, name: 'pageID' },
        { regex: /"delegate_page_id":"(\d+)"/, name: 'delegate_page_id' },
        { regex: /"entity_id":"(\d+)"/, name: 'entity_id' },
        { regex: /page_id=(\d+)/, name: 'page_id param' },
        { regex: /content="fb:\/\/profile\/(\d+)"/, name: 'fb://profile' },
      ];
      for (const { regex, name } of patterns) {
        const match = html.match(regex);
        if (match) {
          logger.info(`Resolved "${pageIdOrUsername}" → ID ${match[1]} (${name} from ${fbUrl})`);
          return match[1];
        }
      }
      logger.warn(`No page ID pattern found in ${fbUrl} (HTML length: ${html.length})`);
    } catch (err) {
      logger.warn(`Fetch failed for ${fbUrl}: ${err.message}`);
    }
  }

  throw new Error(
    `無法自動解析「${pageIdOrUsername}」的數字 Page ID。`
    + `請到該粉專頁面 → 資訊透明度 → 複製「粉絲專頁編號」，`
    + `然後修改粉專網址為 https://www.facebook.com/profile.php?id=數字ID`
  );
}

/**
 * 取得可用的 Meta Access Token
 */
async function getMetaToken(excludeIds = new Set()) {
  const key = await getNextApiKey('meta', excludeIds);
  if (key) return { token: decrypt(key.api_key), keyId: key.id };
  return null;
}

/**
 * 分頁抓取廣告
 * @returns {Promise<{ok: boolean, ads?: any[], errorType?: string, errorCode?: number, errorMessage?: string, pagesFetched?: number}>}
 */
async function paginateAds(startUrl, maxAds) {
  const allAds = [];
  let url = startUrl;
  let page = 0;

  while (url && allAds.length < maxAds) {
    page++;
    const res = await safeFetch(url);
    if (!res.ok) {
      logger.warn(`[paginateAds] Error on page ${page}: ${res.errorMessage} (${res.errorType}/${res.errorCode})`);
      return { ok: false, errorType: res.errorType, errorCode: res.errorCode, errorMessage: res.errorMessage, pagesFetched: page - 1 };
    }
    const items = res.data.data || [];
    logger.info(`[paginateAds] Page ${page}: got ${items.length} items, cumulative: ${allAds.length + items.length}, hasNext: ${!!res.data.paging?.next}`);

    if (items.length === 0) break;
    allAds.push(...items);
    url = res.data.paging?.next || null;
    if (url) await new Promise(r => setTimeout(r, 500));
  }

  return { ok: true, ads: allAds, pagesFetched: page };
}

/**
 * 抓取單一粉專的所有廣告
 */
async function fetchPageAds(pageId, token, options = {}) {
  const {
    maxAds = config.metaMaxAdsPerPage,
    pageName,
    startDate,
    endDate,
    countries = config.metaDefaultCountries,
    activeStatus = config.metaDefaultActiveStatus,
  } = options;

  const countryParam = encodeCountries(countries);
  const dateParams = (startDate ? `&ad_delivery_date_min=${startDate}` : '')
    + (endDate ? `&ad_delivery_date_max=${endDate}` : '');

  const commonParams = `&ad_reached_countries=${countryParam}`
    + `&ad_active_status=${activeStatus}`
    + `&ad_type=ALL`
    + dateParams
    + `&fields=${FIELDS}`
    + `&limit=50`
    + `&access_token=${token}`;

  const errors = [];

  // 策略 1：search_page_ids
  const url1 = `https://graph.facebook.com/${GRAPH_API_VERSION}/ads_archive`
    + `?search_page_ids=${pageId}${commonParams}`;
  logger.info(`[Meta API] search_page_ids=${pageId} countries=${countries.join(',')} status=${activeStatus}`);
  const r1 = await paginateAds(url1, maxAds);
  if (r1.ok && r1.ads.length > 0) {
    return { ads: r1.ads, strategy: 'search_page_ids', errors };
  }
  if (!r1.ok) {
    errors.push({ strategy: 'search_page_ids', ...r1 });
    // Auth / Permission 類錯誤不 fallback，直接中止
    if (r1.errorType === META_ERROR_TYPES.AUTH || r1.errorType === META_ERROR_TYPES.PERMISSION) {
      return { ads: [], strategy: 'search_page_ids', errors, fatal: true };
    }
  }

  // 策略 2：用粉專名稱搜尋
  const searchTerms = pageName ? [pageName] : [];
  if (searchTerms.length === 0) {
    try {
      const fbUrl = `https://www.facebook.com/profile.php?id=${pageId}`;
      const res = await fetch(fbUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
        redirect: 'follow',
      });
      if (res.ok) {
        const html = await res.text();
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/);
        if (titleMatch) {
          const title = titleMatch[1].replace(/\s*[|\-–].*$/, '').replace(/\s*Facebook$/, '').trim();
          if (title && title.length > 1) searchTerms.push(title);
        }
      }
    } catch { /* ignore */ }
  }

  for (const term of searchTerms) {
    if (!term) continue;
    logger.info(`[Meta API] Fallback search_terms="${term}" for page ${pageId}`);
    const url2 = `https://graph.facebook.com/${GRAPH_API_VERSION}/ads_archive`
      + `?search_terms=${encodeURIComponent(term)}${commonParams}`;
    const r2 = await paginateAds(url2, maxAds * 2);
    if (!r2.ok) {
      errors.push({ strategy: `search_terms:${term}`, ...r2 });
      continue;
    }
    const filtered = r2.ads.filter(ad =>
      ad.page_id === pageId || ad.page_id === String(pageId) || ad.page_name === term
    );
    logger.info(`[Meta API] search_terms="${term}" raw=${r2.ads.length} matched=${filtered.length}`);
    if (filtered.length > 0) return { ads: filtered, strategy: `search_terms:${term}`, errors };
  }

  return { ads: [], strategy: 'none', errors };
}

/**
 * 將 Meta API 回傳的廣告轉換為系統格式
 * 注意：ad_snapshot_url 是 HTML 預覽網址，不是媒體連結，不放入 media_urls。
 */
function mapMetaApiItem(item, fanPageId) {
  const bodies = item.ad_creative_bodies || [];
  const titles = item.ad_creative_link_titles || [];
  const descriptions = item.ad_creative_link_descriptions || [];
  const captions = item.ad_creative_link_captions || [];

  const startTime = item.ad_delivery_start_time;
  const stopTime = item.ad_delivery_stop_time;

  return {
    fan_page_id: fanPageId,
    ad_archive_id: String(item.id),
    page_name: item.page_name || '',
    ad_body: bodies.join('\n\n---\n\n'),
    ad_link_title: titles[0] || '',
    ad_link_description: descriptions[0] || '',
    cta_text: '',
    display_url: captions[0] || '',
    ad_url: `https://www.facebook.com/ads/library/?id=${item.id}`,
    format: 'unknown', // Meta Ad Library API 不直接回傳格式，需後續以 snapshot 解析
    media_urls: [],    // Meta API 本身不提供直接媒體 URL
    snapshot_url: item.ad_snapshot_url || '',
    backup_urls: [],
    start_date: typeof startTime === 'string' ? startTime.substring(0, 10) : null,
    end_date: typeof stopTime === 'string' ? stopTime.substring(0, 10) : null,
    is_active: !stopTime,
    publisher_platforms: item.publisher_platforms || [],
  };
}

/**
 * 主要爬蟲管線：使用 Meta Ad Library API
 */
export async function startMetaApiPipeline(jobId, pageUrls, options = {}) {
  const { startDate, endDate, forceUpdate, countries, activeStatus } = options;

  const debug = {
    source: 'meta_api',
    pages: [],
    fatalError: null,
  };

  let totalNew = 0;
  let totalUpdated = 0;
  let totalDup = 0;
  let totalScraped = 0;

  const tokenData = await getMetaToken();
  if (!tokenData) {
    throw new Error('沒有可用的 Meta Access Token。請到設定頁面的「AI / API 金鑰」新增 provider 為「meta」的 Token。');
  }
  const { token, keyId } = tokenData;

  try {
    // 任務初始化：設定總粉專數
    updateJob(jobId, {
      status: 'scraping',
      stage: 'scraping',
      totalPages: pageUrls.length,
      currentIndex: 0,
      itemsFetched: 0,
    });

    for (let i = 0; i < pageUrls.length; i++) {
      const pageUrl = pageUrls[i];
      const pageDebug = { pageUrl, rawCount: 0, afterDateFilter: 0, emptyCount: 0, removedCount: 0, finalCount: 0, strategy: null, errors: [] };

      updateJob(jobId, {
        status: 'scraping',
        stage: 'scraping',
        currentIndex: i + 1,
        totalPages: pageUrls.length,
        currentPageUrl: pageUrl,
        itemsFetched: 0,
        progress: `抓取中 (${i + 1}/${pageUrls.length}): ${pageUrl}`,
      });

      const fanPage = await createFanPage(pageUrl, pageUrl);

      // 解析數字 Page ID
      let pageId = fanPage.numeric_page_id;
      if (!pageId) {
        const rawId = extractPageIdFromUrl(pageUrl);
        try {
          pageId = await resolveNumericPageId(rawId);
          if (pageId) await updateFanPage(fanPage.id, { numeric_page_id: pageId });
        } catch (err) {
          pageDebug.errors.push({ stage: 'resolve_page_id', message: err.message });
          debug.pages.push(pageDebug);
          continue; // 此粉專跳過，繼續處理下一個
        }
      }

      const searchName = fanPage.fb_page_name || '';
      const fetchResult = await fetchPageAds(pageId, token, {
        maxAds: config.metaMaxAdsPerPage,
        pageName: searchName || undefined,
        startDate,
        endDate,
        countries,
        activeStatus,
      });

      pageDebug.strategy = fetchResult.strategy;
      pageDebug.errors.push(...fetchResult.errors.map((e) => ({
        stage: e.strategy,
        errorType: e.errorType,
        errorCode: e.errorCode,
        message: e.errorMessage,
      })));

      // Auth / Permission 類錯誤：整個 pipeline 中止
      if (fetchResult.fatal) {
        debug.pages.push(pageDebug);
        debug.fatalError = pageDebug.errors[pageDebug.errors.length - 1];
        throw new Error(`Meta API Token 權限不足或已失效：${debug.fatalError.message}`);
      }

      const items = fetchResult.ads;
      pageDebug.rawCount = items.length;
      updateJob(jobId, { itemsFetched: items.length });
      logger.info(`[${jobId}] Meta API returned ${items.length} ads for ${pageUrl} (strategy: ${fetchResult.strategy})`);

      // 日期篩選
      let filtered = items;
      if (startDate || endDate) {
        filtered = items.filter((item) => {
          const raw = item.ad_delivery_start_time;
          const adStart = typeof raw === 'string' ? raw.substring(0, 10) : null;
          if (!adStart) return true;
          if (startDate && adStart < startDate) return false;
          if (endDate && adStart > endDate) return false;
          return true;
        });
      }
      pageDebug.afterDateFilter = filtered.length;

      // 轉換 + 套用過濾器
      const mapped = filtered.map((item) => mapMetaApiItem(item, fanPage.id));
      const { ads: nonEmpty, emptyCount, removedCount } = applyAdFilters(mapped);
      pageDebug.emptyCount = emptyCount;
      pageDebug.removedCount = removedCount;
      pageDebug.finalCount = nonEmpty.length;

      totalScraped += nonEmpty.length;

      // 更新粉專真實名稱與 page_id
      if (filtered.length > 0) {
        const firstItem = filtered[0];
        const updates = {};
        if (firstItem.page_name) updates.fb_page_name = firstItem.page_name;
        if (firstItem.page_id && !fanPage.numeric_page_id) updates.numeric_page_id = String(firstItem.page_id);
        if (Object.keys(updates).length > 0) await updateFanPage(fanPage.id, updates);
      }

      if (forceUpdate) {
        if (nonEmpty.length > 0) {
          updateJob(jobId, { status: 'writing', stage: 'writing', progress: `強制更新 ${nonEmpty.length} 筆廣告（${i + 1}/${pageUrls.length}）` });
          const upserted = await upsertAds(nonEmpty);
          totalUpdated += upserted.length;
        }
      } else {
        updateJob(jobId, { status: 'deduplicating', stage: 'deduplicating', progress: `比對 ${nonEmpty.length} 筆（${i + 1}/${pageUrls.length}）` });
        const existingIds = await getExistingAdArchiveIds(fanPage.id);
        const newAds = nonEmpty.filter((ad) => !existingIds.has(ad.ad_archive_id));
        totalDup += nonEmpty.length - newAds.length;

        if (newAds.length > 0) {
          updateJob(jobId, { status: 'writing', stage: 'writing', progress: `寫入 ${newAds.length} 筆新廣告（${i + 1}/${pageUrls.length}）` });
          const inserted = await insertAds(newAds);
          totalNew += inserted.length;
        }
        logger.info(`[${jobId}] ${newAds.length} new, ${nonEmpty.length - newAds.length} duplicates`);
      }

      await updateFanPage(fanPage.id, { last_scraped_at: new Date().toISOString() });
      debug.pages.push(pageDebug);
    }

    // 只有真的抓到資料才標記 Token 成功，避免「抓 0 但成功」誤判
    if (totalScraped > 0) {
      await markApiKeySuccess(keyId);
    }

    updateJob(jobId, {
      status: 'complete',
      progress: '完成',
      result: {
        total: totalScraped,
        newCount: totalNew,
        updatedCount: totalUpdated,
        duplicateCount: totalDup,
        pagesScraped: pageUrls.length,
        forceUpdate: !!forceUpdate,
        source: 'meta_api',
        debug,
      },
    });
  } catch (err) {
    await markApiKeyFailed(keyId);
    updateJob(jobId, { result: { ...(debug ? { debug } : {}) } });
    throw err;
  }
}
