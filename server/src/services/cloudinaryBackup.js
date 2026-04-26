import axios from 'axios';
import crypto from 'crypto';
import { getCloudinary } from '../config/cloudinary.js';
import { updateAd } from './database.js';
import { logger } from '../utils/logger.js';
import { updateJob } from '../jobs/jobManager.js';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://www.facebook.com/',
  Accept: 'image/*, video/*, */*',
};

async function downloadWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await axios.get(url, {
        headers: BROWSER_HEADERS,
        responseType: 'arraybuffer',
        timeout: 30000,
      });
      return {
        buffer: Buffer.from(res.data),
        contentType: res.headers['content-type'] || 'application/octet-stream',
      };
    } catch (err) {
      if (attempt === retries) throw err;
      const delay = Math.pow(2, attempt) * 1000;
      logger.warn(`Download attempt ${attempt} failed, retrying in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

function isVideo(contentType) {
  return contentType.includes('video');
}

function resourceTypeOf(contentType) {
  return isVideo(contentType) ? 'video' : 'image';
}

/**
 * 資料夾結構：meta-ads/{fanPageSlug}/{YYYY-MM}
 * 理由：
 * 1. 交友類粉專廣告更新勤，單粉專年破百支，加年月分層避免 Cloudinary Console 載入慢
 * 2. 月度維度方便未來清理舊備份（砍整個月資料夾）
 * 3. DB 已存完整 secure_url，前端讀取不依賴資料夾結構
 */
function buildFolderPath(fanPageSlug) {
  const now = new Date();
  const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return `meta-ads/${fanPageSlug}/${yearMonth}`;
}

/**
 * 從 FB 粉專 URL 產生乾淨的 Cloudinary 資料夾 slug。
 * 優先順序：
 *   1. profile.php?id=XXX → profile_XXX
 *   2. facebook.com/XXX（vanity URL）→ XXX
 *   3. 純數字 → page_XXX（例如只有 numeric_page_id）
 *   4. fallback → 'unknown'
 * 只保留英數與 _- ，長度上限 60。
 *
 * 範例：
 *   https://www.facebook.com/example_brand/ → example_brand
 *   https://www.facebook.com/profile.php?id=1234567890123456 → profile_1234567890123456
 *   https://www.facebook.com/SampleGarden2000 → SampleGarden2000
 *   1234567890123456 → page_1234567890123456
 */
export function buildFanPageSlug(pageUrl, numericPageId = null) {
  const s = String(pageUrl || '').trim();

  // 1. profile.php?id=XXX
  const profileMatch = s.match(/profile\.php\?id=(\d+)/i);
  if (profileMatch) return `profile_${profileMatch[1]}`;

  // 2. vanity URL：facebook.com/XXX（排除 ads/, pages/, profile.php 等保留路徑）
  //    使用不含 www 的 host，避免誤抓子網域
  const vanityMatch = s.match(/facebook\.com\/([A-Za-z0-9][A-Za-z0-9._-]{1,60})\/?(?:[?#]|$)/i);
  if (vanityMatch) {
    const name = vanityMatch[1];
    const reserved = new Set(['ads', 'pages', 'profile.php', 'groups', 'events', 'marketplace', 'watch']);
    if (!reserved.has(name.toLowerCase())) {
      return name.replace(/[^A-Za-z0-9_-]/g, '_').substring(0, 60);
    }
  }

  // 3. 純數字輸入（例如 numeric_page_id 被當成 pageUrl 傳進來）
  if (/^\d+$/.test(s)) return `page_${s}`;

  // 4. fallback to numeric_page_id
  if (numericPageId) return `page_${numericPageId}`;

  // 5. 最後 fallback：URL 處理（保留原邏輯作為安全網）
  const cleaned = s.replace(/^https?:\/\/(www\.)?facebook\.com\/?/i, '')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .substring(0, 60);
  return cleaned || 'unknown';
}

/**
 * public_id 用 URL md5 取前 12 字元當後綴。
 * 同一 media URL → 同一 public_id，天然去重。
 * 比「ad_archive_id_{i} 索引」穩定，因為 Apify 回傳素材順序可能變動。
 */
function buildPublicId(adArchiveId, mediaUrl) {
  const hash = crypto.createHash('md5').update(mediaUrl).digest('hex').substring(0, 12);
  return `${adArchiveId}_${hash}`;
}

/**
 * Cloudinary Admin API 二次驗證：
 * 上傳後呼叫 resource() 確認實際存在且 bytes > 0。
 * 避免「secure_url 回來但檔案其實沒落地」的假成功。
 */
async function verifyCloudinaryResource(publicId, folderPath, resourceType) {
  const cloudinary = getCloudinary();
  const fullPublicId = `${folderPath}/${publicId}`;
  try {
    const resource = await cloudinary.api.resource(fullPublicId, {
      resource_type: resourceType,
    });
    return !!(resource && resource.bytes > 0);
  } catch (err) {
    logger.warn(`[backup] verifyCloudinaryResource failed for ${fullPublicId}: ${err.message}`);
    return false;
  }
}

async function uploadToCloudinary(buffer, publicId, contentType, folderPath, overwrite = false) {
  const cloudinary = getCloudinary();

  return new Promise((resolve, reject) => {
    const resourceType = isVideo(contentType) ? 'video' : 'image';

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        folder: folderPath,
        resource_type: resourceType,
        overwrite,
        invalidate: overwrite,
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result || !result.secure_url) {
          return reject(new Error('Cloudinary 回傳沒有 secure_url（上傳可能失敗）'));
        }
        resolve(result.secure_url);
      }
    );

    uploadStream.end(buffer);
  });
}

/**
 * Cloudinary 備份整批廣告素材。
 *
 * 流程（每個 media URL）：
 * 1. downloadWithRetry → buffer
 * 2. uploadToCloudinary → secure_url
 * 3. verifyCloudinaryResource (Admin API) → 確認實際存在
 * 4. 三重驗證通過（https + secure_url + bytes>0）才寫入 backupUrls
 *
 * 第三參數 jobId 可選：傳入時，每處理一則素材就心跳一次 updateJob，
 * 避免前端 JobStatusCard 因為 lastHeartbeatAt 老化而誤判「已 XXX 秒無更新」。
 *
 * 注意：此函數不負責去重（是否已備份）。呼叫端應在非強制模式下，
 * 先用 getBackedUpArchiveIds() 過濾掉已完整備份的廣告，再傳入這裡。
 */
export async function backupAdsMedia(ads, fanPageSlug, jobId = null, opts = {}) {
  const { forceOverwrite = false } = opts;
  const folderPath = buildFolderPath(fanPageSlug);
  let backedUpCount = 0;
  const totalAds = ads.length;

  for (let adIdx = 0; adIdx < ads.length; adIdx++) {
    const ad = ads[adIdx];
    try {
      const mediaUrls = ad.media_urls || [];
      if (mediaUrls.length === 0) continue;

      const backupUrls = [];

      for (let i = 0; i < mediaUrls.length; i++) {
        const url = mediaUrls[i];

        // 心跳：即使某個素材下載失敗，也寫一次 updateJob 更新 lastHeartbeatAt
        if (jobId) {
          updateJob(jobId, {
            status: 'backing_up_media',
            stage: 'backing_up_media',
            progress: `備份素材 ${adIdx + 1}/${totalAds}（${ad.ad_archive_id}）`,
          });
        }

        try {
          const { buffer, contentType } = await downloadWithRetry(url);
          const publicId = buildPublicId(ad.ad_archive_id, url);
          const resourceType = resourceTypeOf(contentType);

          const cloudinaryUrl = await uploadToCloudinary(
            buffer, publicId, contentType, folderPath, forceOverwrite
          );

          // 驗證層 1：https + 字串
          if (typeof cloudinaryUrl !== 'string' || !cloudinaryUrl.startsWith('https://')) {
            logger.warn(`[backup] Invalid secure_url for ${publicId}: ${cloudinaryUrl}`);
            continue;
          }

          // 驗證層 2：Admin API 二次查詢確認資源實際存在
          const verified = await verifyCloudinaryResource(publicId, folderPath, resourceType);
          if (!verified) {
            logger.warn(`[backup] Cloudinary verify failed for ${folderPath}/${publicId} — not writing to DB`);
            continue;
          }

          backupUrls.push(cloudinaryUrl);
          logger.info(`[backup] ${forceOverwrite ? 'Overwrote' : 'Uploaded'} ${publicId} (${resourceType}, ${Math.round(buffer.length / 1024)}KB) -> ${cloudinaryUrl}`);

          await new Promise((r) => setTimeout(r, 500));
        } catch (err) {
          // 區分下載錯 vs 上傳錯
          const stage = err.message.includes('Cloudinary') ? 'UPLOAD' : 'DOWNLOAD';
          logger.warn(`[backup][${stage}] ${ad.ad_archive_id}_${i} failed: ${err.message} | url=${url.substring(0, 120)}`);
        }
      }

      if (backupUrls.length > 0 && ad.id) {
        await updateAd(ad.id, { backup_urls: backupUrls });
        backedUpCount++;
      }
    } catch (err) {
      logger.warn(`[backup] Ad ${ad.ad_archive_id}: ${err.message}`);
    }
  }

  return backedUpCount;
}
