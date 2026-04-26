import { useEffect, useState } from 'react';

const PLATFORM_LABELS = {
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  AUDIENCE_NETWORK: 'Audience Network',
  MESSENGER: 'Messenger',
};

function calcRunningDays(startDate, endDate, isActive) {
  if (!startDate) return null;
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : (isActive ? new Date() : null);
  if (!end) return null;
  const diff = Math.ceil((end - start) / 86400000);
  return Math.max(diff, 1);
}

/**
 * 單一素材顯示元件（嚴格模式）：
 *   設計原則：只使用 Cloudinary 備份 URL，不 fallback 到 FB CDN。
 *
 *   理由：
 *   1. 爬蟲抓取流程已包含 Cloudinary 備份步驟，backup_urls 是單一事實來源
 *   2. FB CDN 簽名 URL 12-24 小時過期，fallback 只會掩蓋備份流程的問題
 *   3. 若 backup 為空 → 明確顯示「未備份」錯誤卡 + 原始 FB CDN URL（方便除錯）
 *   4. 若 backup 載入失敗 → 顯示失敗卡 + URL 可點擊測試
 *
 *   影片偵測：若 URL 看起來是 .mp4/video，強制用 <video>（處理 format 誤標）
 */
function looksLikeVideo(url) {
  if (!url) return false;
  return /\.mp4(\?|$)|\.mov(\?|$)|video|\/v\//i.test(url);
}

function MediaItem({ format, backupUrl, mediaUrl, adUrl }) {
  const [hasError, setHasError] = useState(false);

  // 情境 1：沒 backup → 未備份狀態卡（不 fallback 到 FB CDN，避免掩蓋備份流程問題）
  if (!backupUrl) {
    return (
      <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
        <p className="text-sm font-medium text-amber-700 dark:text-amber-400 mb-1">
          尚未備份至 Cloudinary
        </p>
        <p className="text-xs text-gray-600 dark:text-gray-400 mb-2">
          此素材未完成 Cloudinary 備份。可能原因：備份流程失敗、或此廣告為早期資料。
          建議對此粉專使用「強制更新抓取」重新備份。
        </p>
        {mediaUrl && (
          <p className="text-xs text-gray-500 dark:text-gray-500 break-all mb-2">
            原始 FB CDN URL：{mediaUrl.substring(0, 120)}{mediaUrl.length > 120 ? '...' : ''}
          </p>
        )}
        <div className="flex gap-3 text-xs flex-wrap">
          {mediaUrl && (
            <a href={mediaUrl} target="_blank" rel="noopener noreferrer"
              className="text-brand hover:underline">測試 FB CDN（12-24h 可能已過期）</a>
          )}
          {adUrl && (
            <a href={adUrl} target="_blank" rel="noopener noreferrer"
              className="text-brand hover:underline">前往 Meta 廣告檔案庫</a>
          )}
        </div>
      </div>
    );
  }

  // 情境 2：有 backup 但載入失敗 → Cloudinary 備份失敗卡
  if (hasError) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
        <p className="text-sm font-medium text-red-700 dark:text-red-400 mb-1">
          Cloudinary 備份載入失敗
        </p>
        <p className="text-xs text-gray-600 dark:text-gray-400 break-all mb-2">
          {backupUrl.substring(0, 120)}{backupUrl.length > 120 ? '...' : ''}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-500 mb-2">
          可能原因：CDN 傳播延遲、Cloudinary 檔案被刪除、或網路問題。
        </p>
        <div className="flex gap-3 text-xs flex-wrap">
          <a href={backupUrl} target="_blank" rel="noopener noreferrer"
            className="text-brand hover:underline">直接開啟 Cloudinary URL</a>
          {adUrl && (
            <a href={adUrl} target="_blank" rel="noopener noreferrer"
              className="text-brand hover:underline">前往 Meta 廣告檔案庫</a>
          )}
        </div>
      </div>
    );
  }

  // 情境 3：有 backup 且載入成功 → 正常顯示
  const isVideo = format === 'video' || looksLikeVideo(backupUrl);

  if (isVideo) {
    return (
      <video
        controls
        className="w-full rounded-lg bg-black"
        src={backupUrl}
        onError={() => setHasError(true)}
      />
    );
  }

  return (
    <img
      src={backupUrl}
      alt=""
      className="w-full rounded-lg"
      onError={() => setHasError(true)}
    />
  );
}

export default function AdExpandedModal({ ad, onClose, onDelete }) {
  useEffect(() => {
    const handleEsc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  if (!ad) return null;

  const mediaUrls = ad.media_urls || [];
  const backupUrls = ad.backup_urls || [];
  const platforms = ad.publisher_platforms || [];
  const runDays = calcRunningDays(ad.start_date, ad.end_date, ad.is_active);

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-surface dark:bg-dark-surface rounded-[12px] max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border dark:border-dark-border">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{ad.page_name}</h3>
          <div className="flex items-center gap-2">
            {onDelete && (
              <button onClick={() => onDelete(ad.id)}
                className="text-xs text-red-500 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20">
                刪除
              </button>
            )}
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          {/* 素材：嚴格模式 — 只使用 Cloudinary backup；沒備份時顯示錯誤卡，不 fallback FB CDN */}
          {(() => {
            // 以 backup_urls 與 media_urls 中長度較大者為準，逐 index 配對
            const maxLen = Math.max(mediaUrls.length, backupUrls.length);
            const items = [];
            for (let i = 0; i < maxLen; i++) {
              const b = backupUrls[i] || null;
              const m = mediaUrls[i] || null;
              if (b || m) items.push({ backupUrl: b, mediaUrl: m });
            }
            if (items.length === 0) {
              return (
                <div className="bg-gray-100 dark:bg-gray-700 rounded-lg p-8 text-center">
                  <p className="text-sm text-gray-400 dark:text-gray-500">此廣告沒有可顯示的素材</p>
                </div>
              );
            }
            return (
              <div className="space-y-2">
                {items.map((item, i) => (
                  <MediaItem
                    key={i}
                    format={ad.format}
                    backupUrl={item.backupUrl}
                    mediaUrl={item.mediaUrl}
                    adUrl={ad.ad_url}
                  />
                ))}
              </div>
            );
          })()}

          {/* 廣告文案 */}
          <div>
            <h4 className="text-xs text-gray-500 dark:text-gray-400 mb-1">廣告文案</h4>
            {ad.ad_body ? (
              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed">{ad.ad_body}</p>
            ) : (
              <p className="text-sm text-gray-400 italic">（無文案內容）</p>
            )}
          </div>

          {/* 連結預覽 */}
          {(ad.ad_link_title || ad.ad_link_description || ad.cta_text || ad.display_url) && (
            <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 border border-border dark:border-gray-600">
              <h4 className="text-xs text-gray-500 dark:text-gray-400 mb-2">連結預覽</h4>
              {ad.display_url && <p className="text-xs text-gray-400 dark:text-gray-500 uppercase mb-1">{ad.display_url}</p>}
              {ad.ad_link_title && <p className="text-sm font-medium text-text dark:text-dark-text">{ad.ad_link_title}</p>}
              {ad.ad_link_description && <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">{ad.ad_link_description}</p>}
              {ad.cta_text && <span className="inline-block mt-2 text-xs bg-brand text-white px-3 py-1 rounded">{ad.cta_text}</span>}
            </div>
          )}

          {/* Metadata */}
          <div className="grid grid-cols-2 gap-3 text-xs bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <div><span className="text-gray-500 dark:text-gray-400">格式：</span><span className="text-gray-700 dark:text-gray-300 ml-1">{ad.format}</span></div>
            <div><span className="text-gray-500 dark:text-gray-400">狀態：</span><span className={`ml-1 ${ad.is_active ? 'text-green-600 dark:text-green-400' : 'text-gray-500'}`}>{ad.is_active ? '活躍' : '已停止'}</span></div>
            <div><span className="text-gray-500 dark:text-gray-400">開始投放：</span><span className="text-gray-700 dark:text-gray-300 ml-1">{ad.start_date || '-'}</span></div>
            {!ad.is_active && ad.end_date && <div><span className="text-gray-500 dark:text-gray-400">結束日期：</span><span className="text-gray-700 dark:text-gray-300 ml-1">{ad.end_date}</span></div>}
            {runDays !== null && <div><span className="text-gray-500 dark:text-gray-400">{ad.is_active ? '已投放：' : '共投放：'}</span><span className={`ml-1 font-medium ${runDays >= 30 ? 'text-purple-600 dark:text-purple-400' : 'text-gray-700 dark:text-gray-300'}`}>{runDays} 天{ad.is_active ? '（持續中）' : ''}</span></div>}
            {platforms.length > 0 && <div><span className="text-gray-500 dark:text-gray-400">投放平台：</span><span className="text-gray-700 dark:text-gray-300 ml-1">{platforms.map((p) => PLATFORM_LABELS[p] || p).join(', ')}</span></div>}
          </div>

          {ad.ad_url && (
            <a href={ad.ad_url} target="_blank" rel="noopener noreferrer"
              className="inline-block text-sm text-brand dark:text-brand hover:underline">
              在 Meta 廣告檔案庫中查看
            </a>
          )}

        </div>
      </div>
    </div>
  );
}
