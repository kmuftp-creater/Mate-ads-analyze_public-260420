import { Router } from 'express';
import { getAds, getStats, deleteAd, deleteAdsBatch, getAdCountsByFanPage } from '../services/database.js';
import { getSupabase } from '../config/supabase.js';

const router = Router();

router.get('/ads', async (req, res, next) => {
  try {
    const { page = 1, limit = 50, format, search, fanPageId, startDate, endDate } = req.query;
    const result = await getAds({
      fanPageId, format, search, startDate, endDate,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
    });
    res.json(result);
  } catch (err) { next(err); }
});

router.get('/stats', async (req, res, next) => {
  try {
    const { fanPageId } = req.query;
    res.json(await getStats(fanPageId));
  } catch (err) { next(err); }
});

router.get('/ad-counts', async (req, res, next) => {
  try {
    res.json(await getAdCountsByFanPage());
  } catch (err) { next(err); }
});

/**
 * 素材健康診斷：統計某粉專（或全部）廣告的 media_urls / backup_urls 覆蓋率
 * GET /api/sheets/media-health?fanPageId=xxx
 * 回傳：
 *   total: 廣告總數
 *   withMedia: 有 media_urls 的筆數
 *   withBackup: 有 backup_urls 的筆數
 *   orphans: 既無 media 也無 backup 的筆數
 *   samples: 各類別各 3 筆範例（含 ad_archive_id 與 URL 前綴）
 */
router.get('/media-health', async (req, res, next) => {
  try {
    const { fanPageId } = req.query;
    let query = getSupabase().from('ads').select('id, ad_archive_id, format, is_active, media_urls, backup_urls');
    if (fanPageId) query = query.eq('fan_page_id', fanPageId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const total = data.length;
    const withMedia = data.filter((a) => Array.isArray(a.media_urls) && a.media_urls.length > 0).length;
    const withBackup = data.filter((a) => Array.isArray(a.backup_urls) && a.backup_urls.length > 0).length;
    const orphans = data.filter((a) =>
      (!a.media_urls || a.media_urls.length === 0) && (!a.backup_urls || a.backup_urls.length === 0)
    );

    const sampleMap = (arr) => arr.slice(0, 3).map((a) => ({
      id: a.id,
      ad_archive_id: a.ad_archive_id,
      format: a.format,
      is_active: a.is_active,
      media_urls_count: (a.media_urls || []).length,
      backup_urls_count: (a.backup_urls || []).length,
      media_url_preview: (a.media_urls || [])[0]?.substring(0, 100) || null,
      backup_url_preview: (a.backup_urls || [])[0]?.substring(0, 100) || null,
    }));

    res.json({
      total,
      withMedia,
      withBackup,
      mediaOnlyCount: data.filter((a) =>
        Array.isArray(a.media_urls) && a.media_urls.length > 0 &&
        (!a.backup_urls || a.backup_urls.length === 0)
      ).length,
      orphansCount: orphans.length,
      samples: {
        orphans: sampleMap(orphans),
        mediaWithoutBackup: sampleMap(data.filter((a) =>
          Array.isArray(a.media_urls) && a.media_urls.length > 0 &&
          (!a.backup_urls || a.backup_urls.length === 0)
        )),
        healthy: sampleMap(data.filter((a) =>
          Array.isArray(a.backup_urls) && a.backup_urls.length > 0
        )),
      },
    });
  } catch (err) { next(err); }
});

router.delete('/ads/:id', async (req, res, next) => {
  try {
    await deleteAd(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.post('/ads/delete-batch', async (req, res, next) => {
  try {
    const { ids } = req.body;
    if (!ids || ids.length === 0) return res.status(400).json({ error: { message: 'ids is required' } });
    await deleteAdsBatch(ids);
    res.json({ success: true, deleted: ids.length });
  } catch (err) { next(err); }
});

export default router;
