import { useState } from 'react';

const FORMAT_BADGE = {
  image: { label: '圖片', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' },
  video: { label: '影片', color: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' },
  carousel: { label: '輪播', color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300' },
};

const PLATFORM_LABELS = {
  FACEBOOK: 'FB',
  INSTAGRAM: 'IG',
  AUDIENCE_NETWORK: 'AN',
  MESSENGER: 'MSG',
};

function looksLikeVideo(url) {
  if (!url) return false;
  return /\.mp4(\?|$)|\.mov(\?|$)|videohub|\/v\/t/i.test(url);
}

function calcRunningDays(startDate, endDate, isActive) {
  if (!startDate) return null;
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : (isActive ? new Date() : null);
  if (!end) return null;
  const diff = Math.ceil((end - start) / 86400000);
  return Math.max(diff, 1);
}

export default function AdCard({ ad, onClick, isSelected, onToggleSelect }) {
  const badge = FORMAT_BADGE[ad.format] || FORMAT_BADGE.image;
  const mediaUrls = ad.media_urls || [];
  const backupUrls = ad.backup_urls || [];
  // 嚴格模式：縮圖只使用 Cloudinary backup。
  // 理由：爬蟲抓取時已完成 Cloudinary 備份，backup_urls 是永久有效的單一事實來源。
  // 若 backup_urls 為空 → 代表該廣告尚未備份或備份失敗，顯示「未備份」佔位，
  // 不 fallback 到 FB CDN（FB CDN 12-24 小時過期，fallback 會掩蓋備份流程的問題）。
  let thumbnailUrl = null;
  for (const u of backupUrls) {
    if (u && !looksLikeVideo(u)) { thumbnailUrl = u; break; }
  }
  const hasBackup = backupUrls.length > 0;
  const [imgError, setImgError] = useState(false);
  const body = ad.ad_body || '';
  const truncated = body.length > 80 ? body.substring(0, 80) + '...' : body;
  const isEmpty = !body.trim() && mediaUrls.length === 0;
  const platforms = ad.publisher_platforms || [];
  const runDays = calcRunningDays(ad.start_date, ad.end_date, ad.is_active);
  const hasCtaArea = ad.ad_link_title || ad.ad_link_description || ad.cta_text || ad.display_url;

  // 日期顯示邏輯
  let dateText = '';
  if (ad.is_active && ad.start_date) {
    dateText = `${ad.start_date} 起`;
  } else if (!ad.is_active && ad.start_date) {
    dateText = ad.end_date ? `${ad.start_date} ~ ${ad.end_date}` : ad.start_date;
  }

  return (
    <div className={`bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border overflow-hidden cursor-pointer hover:shadow-md transition-shadow ${
      isSelected ? 'border-brand ring-2 ring-brand' : 'border-border dark:border-dark-border'
    } ${isEmpty ? 'opacity-50' : ''}`}>
      {/* 選取核取方塊 */}
      {onToggleSelect && (
        <div className="px-3 pt-2 flex justify-end">
          <input
            type="checkbox"
            checked={isSelected || false}
            onChange={(e) => { e.stopPropagation(); onToggleSelect(ad.id); }}
            className="w-4 h-4 rounded border-gray-300"
          />
        </div>
      )}

      {/* 粉專名稱 + 狀態 */}
      <div className="px-3 pt-2 flex items-center justify-between" onClick={() => onClick?.(ad)}>
        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{ad.page_name}</p>
        <span className={`text-xs px-1.5 py-0.5 rounded shrink-0 ml-1 ${
          ad.is_active
            ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
            : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
        }`}>
          {ad.is_active ? '活躍' : '停止'}
        </span>
      </div>

      {/* 文案 */}
      <div className="px-3 py-1.5" onClick={() => onClick?.(ad)}>
        {truncated ? (
          <p className="text-xs text-gray-700 dark:text-gray-300 leading-relaxed line-clamp-2">{truncated}</p>
        ) : (
          <p className="text-xs text-gray-400 italic">（無文案）</p>
        )}
      </div>

      {/* 素材圖片 — 嚴格模式：只用 Cloudinary backup */}
      <div className="aspect-video bg-gray-100 dark:bg-gray-700 relative" onClick={() => onClick?.(ad)}>
        {thumbnailUrl && !imgError ? (
          <img
            src={thumbnailUrl}
            alt=""
            className="w-full h-full object-cover"
            onError={() => setImgError(true)}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 dark:text-gray-500 p-2">
            <svg className="w-8 h-8 mb-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <span className="text-[10px] text-center leading-tight">
              {!hasBackup ? '未備份' : 'Cloudinary 載入失敗'}
            </span>
          </div>
        )}
        <span className={`absolute top-2 right-2 px-2 py-0.5 rounded text-xs font-medium ${badge.color}`}>{badge.label}</span>
        {runDays !== null && (
          <span className={`absolute top-2 left-2 px-2 py-0.5 rounded text-xs font-medium ${
            runDays >= 30 ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300'
              : 'bg-gray-100/90 text-gray-600 dark:bg-gray-600/90 dark:text-gray-300'
          }`}>
            {ad.is_active ? `已投放 ${runDays} 天` : `共 ${runDays} 天`}
          </span>
        )}
      </div>

      {/* CTA 區塊 */}
      {hasCtaArea && (
        <div className="px-3 py-2 bg-gray-50 dark:bg-gray-750 border-t border-gray-100 dark:border-dark-border" onClick={() => onClick?.(ad)}>
          {ad.display_url && (
            <p className="text-xs text-gray-400 dark:text-gray-500 uppercase truncate">{ad.display_url}</p>
          )}
          {ad.ad_link_title && (
            <p className="text-sm font-medium text-text dark:text-dark-text truncate leading-tight">{ad.ad_link_title}</p>
          )}
          {ad.ad_link_description && (
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">{ad.ad_link_description}</p>
          )}
          {ad.cta_text && (
            <span className="inline-block mt-1 text-xs bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-300 px-2 py-0.5 rounded">
              {ad.cta_text}
            </span>
          )}
        </div>
      )}

      {/* 底部資訊列 */}
      <div className="px-3 py-2 flex items-center justify-between gap-2 border-t border-gray-100 dark:border-dark-border" onClick={() => onClick?.(ad)}>
        <span className="text-xs text-gray-400 truncate">{dateText}</span>
        {platforms.length > 0 && (
          <div className="flex gap-1 shrink-0">
            {platforms.map((p) => (
              <span key={p} className="text-xs bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 px-1 py-0.5 rounded">
                {PLATFORM_LABELS[p] || p}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
