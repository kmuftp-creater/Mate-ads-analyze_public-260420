import { useState, useEffect, useMemo } from 'react';
import { useFanPages } from '../hooks/useFanPages';
import api from '../api/client';
import LoadingSpinner from '../components/common/LoadingSpinner';
import ErrorAlert from '../components/common/ErrorAlert';
import EmptyState from '../components/common/EmptyState';

function calcDays(startDate, endDate, isActive) {
  if (!startDate) return 0;
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : (isActive ? new Date() : start);
  return Math.max(Math.ceil((end - start) / 86400000), 1);
}

function similarity(a, b) {
  if (!a || !b) return 0;
  const sa = a.replace(/\s+/g, '').toLowerCase();
  const sb = b.replace(/\s+/g, '').toLowerCase();
  if (sa === sb) return 1;
  // 短文本用包含比對
  if (sa.length > 20 && sb.length > 20) {
    const shorter = sa.length < sb.length ? sa : sb;
    const longer = sa.length < sb.length ? sb : sa;
    if (longer.includes(shorter)) return 0.9;
    // 取前 50 字比對
    const prefixA = sa.substring(0, 50);
    const prefixB = sb.substring(0, 50);
    if (prefixA === prefixB) return 0.8;
  }
  return 0;
}

export default function CopyRankPage() {
  const { fanPages } = useFanPages();
  const [allAds, setAllAds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedFanPage, setSelectedFanPage] = useState('');
  const [sortBy, setSortBy] = useState('days'); // 'days' | 'usage'
  const [expandedGroup, setExpandedGroup] = useState(null);

  // 載入所有廣告（不分頁）
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const params = { limit: 5000 };
        if (selectedFanPage) params.fanPageId = selectedFanPage;
        const { data } = await api.get('/sheets/ads', { params });
        setAllAds(data.ads || []);
        setError(null);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [selectedFanPage]);

  // 文案聚類 + 排序
  const ranked = useMemo(() => {
    const groups = [];
    const assigned = new Set();

    // 有文案的廣告
    const adsWithBody = allAds.filter((ad) => ad.ad_body && ad.ad_body.trim().length > 0);

    for (let i = 0; i < adsWithBody.length; i++) {
      if (assigned.has(i)) continue;
      const group = { ads: [adsWithBody[i]] };
      assigned.add(i);

      for (let j = i + 1; j < adsWithBody.length; j++) {
        if (assigned.has(j)) continue;
        if (similarity(adsWithBody[i].ad_body, adsWithBody[j].ad_body) >= 0.8) {
          group.ads.push(adsWithBody[j]);
          assigned.add(j);
        }
      }

      // 計算群組統計
      const days = group.ads.map((ad) => calcDays(ad.start_date, ad.end_date, ad.is_active));
      group.maxDays = Math.max(...days);
      group.totalUsage = group.ads.length;
      group.body = group.ads[0].ad_body;
      group.pageName = group.ads[0].page_name;
      group.isActive = group.ads.some((ad) => ad.is_active);
      group.longestAd = group.ads.reduce((a, b) =>
        calcDays(a.start_date, a.end_date, a.is_active) >= calcDays(b.start_date, b.end_date, b.is_active) ? a : b
      );

      groups.push(group);
    }

    // 排序
    if (sortBy === 'days') {
      groups.sort((a, b) => b.maxDays - a.maxDays);
    } else {
      groups.sort((a, b) => b.totalUsage - a.totalUsage || b.maxDays - a.maxDays);
    }

    return groups;
  }, [allAds, sortBy]);

  return (
    <div>
      <h2 className="text-lg font-bold text-text dark:text-dark-text mb-4">文案排行榜</h2>

      {/* 篩選列 */}
      <div className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-4 mb-4 space-y-3">
        {/* 粉專選擇 */}
        {fanPages.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setSelectedFanPage('')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${!selectedFanPage ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}>
              全部品牌
            </button>
            {fanPages.map((fp) => (
              <button key={fp.id} onClick={() => setSelectedFanPage(fp.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${selectedFanPage === fp.id ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}>
                {fp.page_name || fp.page_url}
              </button>
            ))}
          </div>
        )}

        {/* 排序 */}
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500 dark:text-gray-400">排序：</span>
          <button onClick={() => setSortBy('days')}
            className={`text-xs px-3 py-1 rounded ${sortBy === 'days' ? 'bg-purple-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>
            投放天數最長
          </button>
          <button onClick={() => setSortBy('usage')}
            className={`text-xs px-3 py-1 rounded ${sortBy === 'usage' ? 'bg-purple-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>
            使用次數最多
          </button>
        </div>
      </div>

      {loading && <LoadingSpinner text="載入文案資料..." />}
      {error && <ErrorAlert message={error} />}
      {!loading && ranked.length === 0 && <EmptyState message="沒有文案資料。" />}

      {!loading && ranked.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
            共 {ranked.length} 組不重複文案，來自 {allAds.length} 則廣告
          </p>

          {/* 表頭 */}
          <div className="hidden md:grid grid-cols-12 gap-3 px-4 py-2 text-xs text-gray-500 dark:text-gray-400 font-medium">
            <div className="col-span-1">#</div>
            <div className="col-span-5">文案</div>
            <div className="col-span-2 text-center">投放天數</div>
            <div className="col-span-2 text-center">使用次數</div>
            <div className="col-span-2 text-center">狀態</div>
          </div>

          {ranked.map((group, idx) => (
            <div key={idx}>
              <div
                className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border px-4 py-3 cursor-pointer hover:shadow-md transition-shadow grid grid-cols-12 gap-3 items-center"
                onClick={() => setExpandedGroup(expandedGroup === idx ? null : idx)}
              >
                <div className="col-span-1 text-sm font-bold text-gray-400 dark:text-gray-500">
                  {idx + 1}
                </div>
                <div className="col-span-5">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{group.pageName}</p>
                  <p className="text-sm text-gray-700 dark:text-gray-300 line-clamp-2 leading-relaxed">
                    {group.body.length > 120 ? group.body.substring(0, 120) + '...' : group.body}
                  </p>
                </div>
                <div className="col-span-2 text-center">
                  <span className={`text-lg font-bold ${group.maxDays >= 30 ? 'text-purple-600 dark:text-purple-400' : 'text-gray-700 dark:text-gray-300'}`}>
                    {group.maxDays}
                  </span>
                  <p className="text-xs text-gray-400">天</p>
                </div>
                <div className="col-span-2 text-center">
                  <span className={`text-lg font-bold ${group.totalUsage > 1 ? 'text-brand dark:text-brand' : 'text-gray-700 dark:text-gray-300'}`}>
                    {group.totalUsage}
                  </span>
                  <p className="text-xs text-gray-400">次</p>
                </div>
                <div className="col-span-2 text-center">
                  <span className={`text-xs px-2 py-0.5 rounded ${group.isActive ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
                    {group.isActive ? '活躍' : '停止'}
                  </span>
                </div>
              </div>

              {/* 展開詳情 */}
              {expandedGroup === idx && (
                <div className="bg-gray-50 dark:bg-dark-surface/50 rounded-b-lg border border-t-0 border-border dark:border-dark-border px-4 py-3 space-y-3">
                  <div>
                    <h5 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">完整文案</h5>
                    <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed">{group.body}</p>
                  </div>
                  {group.totalUsage > 1 && (
                    <div>
                      <h5 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                        相似版本（{group.totalUsage} 個廣告使用此文案）
                      </h5>
                      <div className="space-y-1">
                        {group.ads.map((ad) => (
                          <div key={ad.id} className="flex items-center justify-between text-xs">
                            <span className="text-gray-600 dark:text-gray-400">
                              ID: ...{ad.ad_archive_id?.slice(-8)}
                            </span>
                            <span className="text-gray-500 dark:text-gray-400">
                              {ad.start_date}{ad.is_active ? ' 起' : ad.end_date ? ` ~ ${ad.end_date}` : ''}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded ${ad.is_active ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
                              {calcDays(ad.start_date, ad.end_date, ad.is_active)} 天
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {group.longestAd.ad_url && (
                    <a href={group.longestAd.ad_url} target="_blank" rel="noopener noreferrer"
                      className="inline-block text-xs text-brand dark:text-brand hover:underline">
                      在 Meta 廣告檔案庫中查看
                    </a>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
