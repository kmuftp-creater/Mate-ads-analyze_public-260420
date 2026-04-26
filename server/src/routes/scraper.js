import { Router } from 'express';
import { createJob, getJob, listJobs, updateJob } from '../jobs/jobManager.js';
import { startMetaApiPipeline } from '../services/metaApi.js';
import { startScrapePipeline } from '../services/apify.js';
import { logger } from '../utils/logger.js';

const router = Router();

/**
 * POST /api/scrape
 * Body: { pageUrls, startDate?, endDate?, forceUpdate?, source? }
 * source: 'auto'(預設) | 'meta' | 'apify'
 *
 * 註：Meta Graph API 僅對政治/社會議題/歐盟地區廣告有效，對一般商業廣告
 *     （交友、電商等）回 0 筆。'auto' 改為直接走 Apify；'meta' 選項保留
 *     給政治廣告用例，前端預設隱藏。
 */
router.post('/', async (req, res, next) => {
  try {
    let {
      pageUrls, pageUrl, startDate, endDate, forceUpdate, source,
      countries, activeStatus, // Meta API 專用
      country, apifyActiveStatus, // Apify 專用（預設 'all'）
    } = req.body;

    if (!pageUrls && pageUrl) pageUrls = [pageUrl];
    if (!pageUrls || pageUrls.length === 0) {
      return res.status(400).json({ error: { message: 'pageUrls is required' } });
    }

    const job = createJob();
    const scrapeSource = source || 'auto';
    logger.info(`Scrape job ${job.jobId}: ${pageUrls.length} pages, source: ${scrapeSource}`);

    const metaOpts = {
      startDate, endDate,
      forceUpdate: !!forceUpdate,
      countries,       // undefined 時用 env 預設
      activeStatus,    // undefined 時用 env 預設
    };
    const apifyOpts = {
      startDate, endDate,
      forceUpdate: !!forceUpdate,
      country: country || 'ALL',
      // 維持 'all'：使用者截圖證實 FB Ad Library 網頁在 active_status=all 也顯示 2025/2026 新廣告；
      // 問題不在 active vs all 的篩選，而在 actor 回的資料集本身與 FB 網頁不一致。
      activeStatus: apifyActiveStatus || 'all',
    };

    if (scrapeSource === 'meta') {
      // 明確指定走 Meta API（政治廣告專用，前端預設隱藏此選項）
      startMetaApiPipeline(job.jobId, pageUrls, metaOpts).catch((err) => {
        logger.error(`Meta API pipeline error: ${err.message}`);
        updateJob(job.jobId, { status: 'error', error: err.message });
      });
    } else if (scrapeSource === 'apify' || scrapeSource === 'auto') {
      // 'auto'（預設）與 'apify' 都直接走 Apify。
      // 過去 'auto' 會先試 Meta API 再 fallback，但一般商業廣告 Meta 必 0 筆，
      // 反而多浪費 2-5 秒 API 等待，故改為直接 Apify。
      startScrapePipeline(job.jobId, pageUrls, apifyOpts).catch((err) => {
        logger.error(`Apify pipeline error: ${err.message}`);
        updateJob(job.jobId, { status: 'error', error: err.message });
      });
    }

    res.status(201).json({ jobId: job.jobId });
  } catch (err) {
    next(err);
  }
});

router.get('/history', (req, res) => {
  res.json({ jobs: listJobs() });
});

router.get('/:jobId', (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) return res.status(404).json({ error: { message: 'Job not found' } });
  res.json(job);
});

export default router;
