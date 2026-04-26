import { useState, useEffect } from 'react';
import { getStats } from '../api/client';
import { useFanPages } from '../hooks/useFanPages';
import StatsOverview from '../components/dashboard/StatsOverview';
import HookStatsWall from '../components/dashboard/HookStatsWall';
import FormatPieChart from '../components/dashboard/FormatPieChart';
import LoadingSpinner from '../components/common/LoadingSpinner';
import ErrorAlert from '../components/common/ErrorAlert';
import EmptyState from '../components/common/EmptyState';

export default function DashboardPage() {
  const { fanPages } = useFanPages();
  const [selectedFanPage, setSelectedFanPage] = useState('');
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchStats = async (fanPageId) => {
    setLoading(true);
    try {
      const data = await getStats(fanPageId || undefined);
      setStats(data);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchStats(selectedFanPage); }, [selectedFanPage]);

  if (loading) return <LoadingSpinner text="載入統計資料..." />;
  if (error) return <ErrorAlert message={error} onRetry={() => fetchStats(selectedFanPage)} />;
  if (!stats || stats.totalAds === 0) return <EmptyState message="尚無廣告資料，請先使用爬蟲抓取。" />;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-text dark:text-dark-text">儀表板</h2>
        {fanPages.length > 1 && (
          <select
            value={selectedFanPage}
            onChange={(e) => setSelectedFanPage(e.target.value)}
            className="border border-border dark:border-dark-border bg-surface dark:bg-dark-surface text-text dark:text-dark-text rounded-[8px] px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-brand"
          >
            <option value="">全部粉專</option>
            {fanPages.map((fp) => (
              <option key={fp.id} value={fp.id}>{fp.page_name || fp.page_url}</option>
            ))}
          </select>
        )}
      </div>
      <StatsOverview stats={stats} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <HookStatsWall hooks={stats.topHooks} />
        <FormatPieChart distribution={stats.formatDistribution} />
      </div>
    </div>
  );
}
