import axios from 'axios';
import { logger } from '../utils/logger.js';
import { uploadBuffer } from './googleDrive.js';
import { getAllAds, updateCell } from './googleSheets.js';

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
      logger.warn(`Download attempt ${attempt} failed for ${url}, retrying in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

function getExtension(contentType, url) {
  if (contentType.includes('video/mp4')) return 'mp4';
  if (contentType.includes('video')) return 'mp4';
  if (contentType.includes('image/png')) return 'png';
  if (contentType.includes('image/gif')) return 'gif';
  if (contentType.includes('image/webp')) return 'webp';
  if (contentType.includes('image/jpeg') || contentType.includes('image/jpg')) return 'jpg';

  const urlPath = new URL(url).pathname;
  const ext = urlPath.split('.').pop();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'mov'].includes(ext)) return ext;

  return 'jpg';
}

export async function backupAdsMedia(newAds, sheetStartRow) {
  let backedUpCount = 0;

  for (let idx = 0; idx < newAds.length; idx++) {
    const ad = newAds[idx];
    try {
      const mediaUrls = JSON.parse(ad.media_urls || '[]');
      if (mediaUrls.length === 0) {
        logger.info(`[backup] Ad ${ad.ad_id}: no media URLs, skipping`);
        continue;
      }

      logger.info(`[backup] Ad ${ad.ad_id}: downloading ${mediaUrls.length} media files`);
      const driveUrls = [];

      for (let i = 0; i < mediaUrls.length; i++) {
        const url = mediaUrls[i];
        try {
          logger.info(`[backup] Downloading ${url.substring(0, 80)}...`);
          const { buffer, contentType } = await downloadWithRetry(url);
          logger.info(`[backup] Downloaded ${buffer.length} bytes (${contentType})`);

          const ext = getExtension(contentType, url);
          const fileName = `${ad.ad_id}_${i}.${ext}`;

          const driveUrl = await uploadBuffer(buffer, fileName, contentType);
          logger.info(`[backup] Uploaded to Drive: ${driveUrl}`);
          driveUrls.push(driveUrl);

          await new Promise((r) => setTimeout(r, 1000));
        } catch (err) {
          logger.warn(`[backup] Failed to backup media ${url.substring(0, 80)}: ${err.message}`);
        }
      }

      if (driveUrls.length > 0) {
        ad.drive_backup_urls = JSON.stringify(driveUrls);

        // 回寫 Drive 連結到 Google Sheet（J 欄）
        if (sheetStartRow) {
          const sheetRow = sheetStartRow + idx;
          await updateCell(sheetRow, 'J', JSON.stringify(driveUrls));
          logger.info(`[backup] Updated Sheet row ${sheetRow} with Drive URLs`);
        }

        backedUpCount++;
      }
    } catch (err) {
      logger.warn(`[backup] Failed to process ad ${ad.ad_id}: ${err.message}`);
    }
  }

  return backedUpCount;
}

export async function startMediaBackupPipeline(jobId) {
  const { updateJob } = await import('../jobs/jobManager.js');

  updateJob(jobId, { status: 'scanning', progress: '掃描缺少備份的廣告' });

  const ads = await getAllAds();
  const needsBackup = ads.filter(
    (ad) => ad.media_urls && ad.media_urls !== '[]' && (!ad.drive_backup_urls || ad.drive_backup_urls === '')
  );

  if (needsBackup.length === 0) {
    updateJob(jobId, { status: 'complete', progress: '所有素材已備份', result: { backedUp: 0 } });
    return;
  }

  updateJob(jobId, { status: 'backing_up', progress: `備份 ${needsBackup.length} 則廣告素材` });

  let done = 0;
  for (let rowIdx = 0; rowIdx < ads.length; rowIdx++) {
    const ad = ads[rowIdx];
    if (!needsBackup.includes(ad)) continue;

    try {
      const mediaUrls = JSON.parse(ad.media_urls || '[]');
      const driveUrls = [];

      for (let i = 0; i < mediaUrls.length; i++) {
        try {
          const { buffer, contentType } = await downloadWithRetry(mediaUrls[i]);
          const ext = getExtension(contentType, mediaUrls[i]);
          const fileName = `${ad.ad_id}_${i}.${ext}`;
          const driveUrl = await uploadBuffer(buffer, fileName, contentType);
          driveUrls.push(driveUrl);
          await new Promise((r) => setTimeout(r, 1000));
        } catch (err) {
          logger.warn(`Backup failed for ${mediaUrls[i]}: ${err.message}`);
        }
      }

      if (driveUrls.length > 0) {
        const sheetRow = rowIdx + 2;
        await updateCell(sheetRow, 'J', JSON.stringify(driveUrls));
        done++;
      }

      updateJob(jobId, { progress: `${done}/${needsBackup.length} 完成` });
    } catch (err) {
      logger.warn(`Error backing up ad ${ad.ad_id}: ${err.message}`);
    }
  }

  updateJob(jobId, { status: 'complete', progress: '備份完成', result: { backedUp: done } });
}
