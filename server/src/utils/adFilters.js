/**
 * 共用廣告過濾器
 * Apify 與 Meta API 兩條 pipeline 使用同一套過濾邏輯
 */

const REMOVED_KEYWORDS = [
  "didn't follow our Advertising Standards",
  'THIS CONTENT WAS REMOVED',
  'This ad was removed',
];

/**
 * 被 Meta 移除的廣告
 */
export function isRemovedAd(ad) {
  const body = ad.ad_body || '';
  const title = ad.ad_link_title || '';
  const haystack = `${body} ${title}`;
  return REMOVED_KEYWORDS.some((kw) => haystack.includes(kw));
}

/**
 * 空廣告：無文案、無素材、無標題
 */
export function isEmptyAd(ad) {
  const hasBody = ad.ad_body && ad.ad_body.trim().length > 0;
  const hasMedia = ad.media_urls && ad.media_urls.length > 0;
  const hasTitle = ad.ad_link_title && ad.ad_link_title.trim().length > 0;
  return !hasBody && !hasMedia && !hasTitle;
}

/**
 * 套用全部過濾，回傳 { ads, emptyCount, removedCount }
 */
export function applyAdFilters(mapped) {
  let emptyCount = 0;
  let removedCount = 0;
  const ads = [];
  for (const ad of mapped) {
    if (isRemovedAd(ad)) { removedCount++; continue; }
    if (isEmptyAd(ad)) { emptyCount++; continue; }
    ads.push(ad);
  }
  return { ads, emptyCount, removedCount };
}
