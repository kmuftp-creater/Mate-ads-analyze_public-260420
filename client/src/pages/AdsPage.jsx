import { useState, useEffect } from 'react';
import { useAds } from '../hooks/useAds';
import { useFanPages } from '../hooks/useFanPages';
import AdFilters from '../components/ads/AdFilters';
import AdGrid from '../components/ads/AdGrid';
import AdExpandedModal from '../components/ads/AdExpandedModal';
import LoadingSpinner from '../components/common/LoadingSpinner';
import ErrorAlert from '../components/common/ErrorAlert';
import EmptyState from '../components/common/EmptyState';
import api from '../api/client';

export default function AdsPage() {
  const { ads, pagination, loading, error, updateParams, refresh } = useAds();
  const { fanPages } = useFanPages();
  const [selectedAd, setSelectedAd] = useState(null);
  const [selectedFanPage, setSelectedFanPage] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [hideEmpty, setHideEmpty] = useState(true);
  const [activeOnly, setActiveOnly] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [adCounts, setAdCounts] = useState({});

  // 載入各粉專廣告計數
  useEffect(() => {
    api.get('/sheets/ad-counts').then(({ data }) => setAdCounts(data)).catch(() => {});
  }, [ads]); // ads 變化時重新載入

  const handleFanPageChange = (fanPageId) => {
    setSelectedFanPage(fanPageId);
    setSelectedIds(new Set());
    updateParams({ fanPageId: fanPageId || undefined, startDate: startDate || undefined, endDate: endDate || undefined });
  };

  const handleFilter = ({ search, format }) => {
    setSelectedIds(new Set());
    updateParams({
      search, format: format || undefined,
      fanPageId: selectedFanPage || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    });
  };

  const handleDateChange = (field, value) => {
    if (field === 'startDate') setStartDate(value);
    if (field === 'endDate') setEndDate(value);
    const dates = { startDate, endDate };
    dates[field] = value;
    updateParams({
      fanPageId: selectedFanPage || undefined,
      startDate: dates.startDate || undefined,
      endDate: dates.endDate || undefined,
    });
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`確定要刪除 ${selectedIds.size} 則廣告？此操作無法復原。`)) return;
    await api.post('/sheets/ads/delete-batch', { ids: Array.from(selectedIds) });
    setSelectedIds(new Set());
    refresh();
  };

  const handleDeleteSingle = async (id) => {
    if (!confirm('確定要刪除此廣告？')) return;
    await api.delete(`/sheets/ads/${id}`);
    setSelectedAd(null);
    refresh();
  };

  // 前端過濾（隱藏空廣告、僅活躍）
  const filteredAds = ads.filter((ad) => {
    if (hideEmpty) {
      const hasBody = ad.ad_body && ad.ad_body.trim().length > 0;
      const hasMedia = (ad.media_urls || []).length > 0;
      if (!hasBody && !hasMedia) return false;
    }
    if (activeOnly && !ad.is_active) return false;
    return true;
  });

  const hiddenCount = ads.length - filteredAds.length;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-text dark:text-dark-text">廣告瀏覽</h2>
        {selectedIds.size > 0 && (
          <button onClick={handleDeleteSelected}
            className="bg-error text-white px-4 py-1.5 rounded-[8px] text-sm hover:bg-red-600 transition-colors">
            刪除已選 ({selectedIds.size})
          </button>
        )}
      </div>

      {/* 粉專選擇 + 活躍廣告數 */}
      {fanPages.length > 0 && (
        <div className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-4 mb-4">
          <label className="block text-xs text-gray-500 dark:text-gray-400 mb-2">選擇粉專</label>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => handleFanPageChange('')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                !selectedFanPage ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'
              }`}>
              全部
              {Object.keys(adCounts).length > 0 && (
                <span className="ml-1 opacity-70">
                  ({Object.values(adCounts).reduce((s, c) => s + c.active, 0)}/{Object.values(adCounts).reduce((s, c) => s + c.total, 0)})
                </span>
              )}
            </button>
            {fanPages.map((fp) => {
              const counts = adCounts[fp.id] || { total: 0, active: 0 };
              return (
                <button key={fp.id} onClick={() => handleFanPageChange(fp.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1 ${
                    selectedFanPage === fp.id ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'
                  }`}>
                  {fp.page_name || fp.page_url}
                  {counts.total > 0 && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                      selectedFanPage === fp.id
                        ? 'bg-white/20'
                        : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                    }`}>
                      {counts.active}/{counts.total}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <AdFilters
        onFilter={handleFilter}
        hideEmpty={hideEmpty}
        onToggleHideEmpty={() => setHideEmpty(!hideEmpty)}
        activeOnly={activeOnly}
        onToggleActiveOnly={() => setActiveOnly(!activeOnly)}
        startDate={startDate}
        endDate={endDate}
        onDateChange={handleDateChange}
      />

      {loading && <LoadingSpinner text="載入廣告..." />}
      {error && <ErrorAlert message={error} onRetry={refresh} />}
      {!loading && !error && ads.length === 0 && <EmptyState message="沒有符合條件的廣告。" />}
      {!loading && !error && ads.length > 0 && (
        <>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              共 {pagination.total} 筆，第 {pagination.page}/{pagination.totalPages} 頁
              {hiddenCount > 0 && (
                <span className="ml-2 text-gray-400">（已隱藏 {hiddenCount} 筆）</span>
              )}
            </p>
          </div>
          <AdGrid ads={filteredAds} onAdClick={setSelectedAd} selectedIds={selectedIds} onToggleSelect={toggleSelect} />
          {pagination.totalPages > 1 && (
            <div className="flex justify-center gap-2 mt-6">
              <button onClick={() => updateParams({ page: pagination.page - 1 })} disabled={pagination.page <= 1}
                className="px-3 py-1 rounded border border-gray-300 dark:border-gray-600 text-sm text-gray-700 dark:text-gray-300 disabled:opacity-50">上一頁</button>
              <span className="px-3 py-1 text-sm text-gray-600 dark:text-gray-400">{pagination.page} / {pagination.totalPages}</span>
              <button onClick={() => updateParams({ page: pagination.page + 1 })} disabled={pagination.page >= pagination.totalPages}
                className="px-3 py-1 rounded border border-gray-300 dark:border-gray-600 text-sm text-gray-700 dark:text-gray-300 disabled:opacity-50">下一頁</button>
            </div>
          )}
        </>
      )}

      {selectedAd && <AdExpandedModal ad={selectedAd} onClose={() => setSelectedAd(null)} onDelete={handleDeleteSingle} />}
    </div>
  );
}
