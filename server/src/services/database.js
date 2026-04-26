import { getSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';

export async function initDatabase() {
  const supabase = getSupabase();
  const { error } = await supabase.from('fan_pages').select('id').limit(1);
  if (error && error.code === '42P01') {
    logger.warn('Database tables not found. Please run schema.sql in Supabase SQL Editor.');
    return false;
  }
  if (error) {
    logger.error(`Database connection error: ${error.message}`);
    return false;
  }
  logger.info('Database connected successfully');
  return true;
}

// ==================== 粉專群組 ====================

export async function getAllGroups() {
  const { data, error } = await getSupabase()
    .from('fan_page_groups')
    .select('*')
    .order('sort_order');
  if (error) throw new Error(error.message);
  return data;
}

export async function createGroup(name) {
  const { data, error } = await getSupabase()
    .from('fan_page_groups')
    .insert({ name })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateGroup(id, updates) {
  const { data, error } = await getSupabase()
    .from('fan_page_groups')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteGroup(id) {
  const { error } = await getSupabase()
    .from('fan_page_groups')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// ==================== 粉專管理 ====================

export async function getAllFanPages() {
  const { data, error } = await getSupabase()
    .from('fan_pages')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data;
}

export async function getFanPage(id) {
  const { data, error } = await getSupabase()
    .from('fan_pages')
    .select('*')
    .eq('id', id)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function createFanPage(pageUrl, pageName) {
  const { data: existing } = await getSupabase()
    .from('fan_pages')
    .select('id')
    .eq('page_url', pageUrl)
    .single();
  if (existing) return existing;

  const { data, error } = await getSupabase()
    .from('fan_pages')
    .insert({ page_url: pageUrl, page_name: pageName })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateFanPage(id, updates) {
  const { data, error } = await getSupabase()
    .from('fan_pages')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteFanPage(id) {
  const { error } = await getSupabase()
    .from('fan_pages')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function getFavoritePages() {
  const { data, error } = await getSupabase()
    .from('fan_pages')
    .select('*')
    .eq('is_favorite', true)
    .order('page_name');
  if (error) throw new Error(error.message);
  return data;
}

export async function getPagesByGroup(groupId) {
  const { data, error } = await getSupabase()
    .from('fan_pages')
    .select('*')
    .eq('group_id', groupId)
    .order('page_name');
  if (error) throw new Error(error.message);
  return data;
}

// ==================== 最愛分類標籤 ====================

export async function getAllFavoriteTags() {
  const { data, error } = await getSupabase()
    .from('favorite_tags')
    .select('*')
    .order('sort_order');
  if (error) throw new Error(error.message);
  return data;
}

export async function createFavoriteTag(name, color) {
  const { data, error } = await getSupabase()
    .from('favorite_tags')
    .insert({ name, color: color || '#3B82F6' })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateFavoriteTag(id, updates) {
  const { data, error } = await getSupabase()
    .from('favorite_tags')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteFavoriteTag(id) {
  const { error } = await getSupabase()
    .from('favorite_tags')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// ==================== 廣告管理 ====================

export async function getAds({ fanPageId, format, search, startDate, endDate, page = 1, limit = 50 }) {
  let query = getSupabase().from('ads').select('*', { count: 'exact' });
  if (fanPageId) query = query.eq('fan_page_id', fanPageId);
  if (format && format !== 'all') query = query.eq('format', format);
  if (search) query = query.ilike('ad_body', `%${search}%`);
  if (startDate) query = query.gte('start_date', startDate);
  if (endDate) query = query.lte('start_date', endDate);

  const offset = (page - 1) * limit;
  query = query.order('scraped_at', { ascending: false }).range(offset, offset + limit - 1);

  const { data, error, count } = await query;
  if (error) throw new Error(error.message);
  return {
    ads: data,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  };
}

export async function deleteAd(id) {
  const { error } = await getSupabase().from('ads').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteAdsBatch(ids) {
  const { error } = await getSupabase().from('ads').delete().in('id', ids);
  if (error) throw new Error(error.message);
}

export async function insertAds(ads) {
  const { data, error } = await getSupabase().from('ads').insert(ads).select();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateAd(id, updates) {
  const { error } = await getSupabase().from('ads').update(updates).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function upsertAds(ads) {
  const { data, error } = await getSupabase()
    .from('ads')
    .upsert(ads, { onConflict: 'fan_page_id,ad_archive_id' })
    .select();
  if (error) throw new Error(error.message);
  return data;
}

// ==================== 統計 ====================

export async function getStats(fanPageId) {
  let query = getSupabase().from('ads').select('*');
  if (fanPageId) query = query.eq('fan_page_id', fanPageId);

  const { data: ads, error } = await query;
  if (error) throw new Error(error.message);

  const formatCounts = {};
  const hookCounts = {};
  let activeCount = 0;
  const pageSet = new Set();

  for (const ad of ads) {
    formatCounts[ad.format] = (formatCounts[ad.format] || 0) + 1;
    if (ad.is_active) activeCount++;
    if (ad.page_name) pageSet.add(ad.page_name);
    const body = (ad.ad_body || '').trim();
    if (body) {
      const firstLine = body.split('\n')[0].trim();
      if (firstLine.length > 0 && firstLine.length <= 200) {
        hookCounts[firstLine] = (hookCounts[firstLine] || 0) + 1;
      }
    }
  }

  return {
    totalAds: ads.length,
    activeAds: activeCount,
    pagesTracked: pageSet.size,
    formatDistribution: Object.entries(formatCounts).map(([format, count]) => ({ format, count })),
    topHooks: Object.entries(hookCounts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([hook, count]) => ({ hook, count })),
  };
}

// ==================== 各粉專廣告計數 ====================

export async function getAdCountsByFanPage() {
  const { data, error } = await getSupabase()
    .from('ads')
    .select('fan_page_id, is_active');
  if (error) throw new Error(error.message);

  const counts = {};
  for (const ad of data) {
    if (!counts[ad.fan_page_id]) counts[ad.fan_page_id] = { total: 0, active: 0 };
    counts[ad.fan_page_id].total++;
    if (ad.is_active) counts[ad.fan_page_id].active++;
  }
  return counts;
}

// ==================== 去重 ====================

export async function getExistingAdArchiveIds(fanPageId) {
  let query = getSupabase().from('ads').select('ad_archive_id');
  if (fanPageId) query = query.eq('fan_page_id', fanPageId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return new Set(data.map((d) => d.ad_archive_id));
}

/**
 * 查詢指定粉專中，已完整備份的 ad_archive_id。
 * 完整備份定義：media_urls.length > 0 且 backup_urls.length >= media_urls.length
 * 用於爬蟲層去重：已備份過的廣告不再送進 Cloudinary，節省流量與時間。
 * 強制模式 (forceUpdate=true) 時呼叫端不應使用此函數過濾。
 */
export async function getBackedUpArchiveIds(fanPageId, archiveIds) {
  if (!archiveIds || archiveIds.length === 0) return [];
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

// ==================== 活躍狀態同步 ====================

/**
 * 取得指定粉專目前 is_active=true 的所有廣告（id + ad_archive_id）。
 * 供 startScrapePipeline 在本次 scrape 成功後做差異比對使用。
 */
export async function getActiveAdsByFanPage(fanPageId) {
  const { data, error } = await getSupabase()
    .from('ads')
    .select('id, ad_archive_id')
    .eq('fan_page_id', fanPageId)
    .eq('is_active', true);
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * 將指定 ad id 批次標記為 is_active=false，並補上 end_date（若尚未填）。
 * 用於 scrape 成功但這些 ad 本次未被 actor 回傳的情境。
 */
export async function markAdsInactive(adIds, endDate) {
  if (!adIds || adIds.length === 0) return 0;

  // Supabase 不支援 COALESCE 語法，分兩步：
  // 1. 先把 is_active 改 false（全部要做）
  // 2. 再把 end_date 為 null 的那些補上 endDate
  const { error: err1 } = await getSupabase()
    .from('ads')
    .update({ is_active: false })
    .in('id', adIds);
  if (err1) throw new Error(err1.message);

  if (endDate) {
    const { error: err2 } = await getSupabase()
      .from('ads')
      .update({ end_date: endDate })
      .in('id', adIds)
      .is('end_date', null);
    if (err2) throw new Error(err2.message);
  }

  return adIds.length;
}

// ==================== Apify 帳號 ====================

export async function getApifyAccounts() {
  const { data, error } = await getSupabase()
    .from('apify_accounts')
    .select('*')
    .order('created_at');
  if (error) throw new Error(error.message);
  return data;
}

export async function createApifyAccount(label, token) {
  const { data, error } = await getSupabase()
    .from('apify_accounts')
    .insert({ label, token })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateApifyAccount(id, updates) {
  const { data, error } = await getSupabase()
    .from('apify_accounts')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteApifyAccount(id) {
  const { error } = await getSupabase().from('apify_accounts').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function getNextAvailableToken(excludeIds = new Set()) {
  const accounts = await getApifyAccounts();
  const now = new Date();

  for (const acc of accounts) {
    const lastReset = new Date(acc.last_reset_at);
    if (now.getMonth() !== lastReset.getMonth() || now.getFullYear() !== lastReset.getFullYear()) {
      await updateApifyAccount(acc.id, { monthly_usage: 0, last_reset_at: now.toISOString() });
      acc.monthly_usage = 0;
    }
  }

  const available = accounts
    .filter((a) => a.is_active && a.monthly_usage < a.monthly_limit && !excludeIds.has(a.id))
    .sort((a, b) => a.monthly_usage - b.monthly_usage);

  return available.length > 0 ? available[0] : null;
}

export async function recordApifyUsage(accountId, cost) {
  const { data: acc } = await getSupabase()
    .from('apify_accounts')
    .select('monthly_usage')
    .eq('id', accountId)
    .single();
  if (!acc) return;
  await updateApifyAccount(accountId, {
    monthly_usage: (acc.monthly_usage || 0) + cost,
    last_used_at: new Date().toISOString(),
  });
}

// ==================== API 金鑰管理 ====================

export async function getApiKeys() {
  const { data, error } = await getSupabase()
    .from('api_keys')
    .select('*')
    .order('provider')
    .order('created_at');
  if (error) throw new Error(error.message);
  return data;
}

export async function createApiKey(provider, apiKey, apiSecret, label, extraConfig) {
  const { data, error } = await getSupabase()
    .from('api_keys')
    .insert({
      provider,
      api_key: apiKey,
      api_secret: apiSecret || null,
      label: label || `${provider} key`,
      extra_config: extraConfig || {},
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateApiKey(id, updates) {
  const { data, error } = await getSupabase()
    .from('api_keys')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteApiKey(id) {
  const { error } = await getSupabase().from('api_keys').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * 取得某 provider 的下一個可用 key。
 * 邏輯：
 * 1. 篩選 is_active=true 且 fail_count < 5 的 key
 * 2. 優先選 fail_count 最低的
 * 3. 同分時選最久沒使用的
 * 4. 全部不可用時回傳 null
 */
export async function getNextApiKey(provider, excludeIds = new Set()) {
  const { data, error } = await getSupabase()
    .from('api_keys')
    .select('*')
    .eq('provider', provider)
    .eq('is_active', true)
    .order('fail_count')
    .order('last_used_at', { ascending: true, nullsFirst: true });

  if (error) throw new Error(error.message);

  const available = (data || []).filter((k) => k.fail_count < 5 && !excludeIds.has(k.id));
  return available.length > 0 ? available[0] : null;
}

/**
 * 標記 key 使用成功（重置 fail_count）
 */
export async function markApiKeySuccess(id) {
  await getSupabase()
    .from('api_keys')
    .update({ fail_count: 0, last_used_at: new Date().toISOString() })
    .eq('id', id);
}

/**
 * 標記 key 使用失敗（累加 fail_count）
 */
export async function markApiKeyFailed(id) {
  const { data } = await getSupabase()
    .from('api_keys')
    .select('fail_count')
    .eq('id', id)
    .single();

  await getSupabase()
    .from('api_keys')
    .update({
      fail_count: (data?.fail_count || 0) + 1,
      last_failed_at: new Date().toISOString(),
    })
    .eq('id', id);
}

/**
 * 取得某 provider 所有 key 的數量統計
 */
export async function getApiKeyStats(provider) {
  const { data, error } = await getSupabase()
    .from('api_keys')
    .select('*')
    .eq('provider', provider);

  if (error) throw new Error(error.message);
  const total = data.length;
  const active = data.filter((k) => k.is_active && k.fail_count < 5).length;
  return { total, active };
}
