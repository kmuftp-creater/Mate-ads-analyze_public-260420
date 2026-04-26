const cards = [
  { key: 'totalAds', label: '總廣告數', color: 'bg-brand' },
  { key: 'activeAds', label: '活躍廣告', color: 'bg-green-500' },
  { key: 'pagesTracked', label: '追蹤粉絲頁', color: 'bg-purple-500' },
];

export default function StatsOverview({ stats }) {
  if (!stats) return null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
      {cards.map((card) => (
        <div key={card.key} className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-5">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 ${card.color} rounded-lg flex items-center justify-center`}>
              <span className="text-white text-lg font-bold">{String(stats[card.key] || 0).charAt(0)}</span>
            </div>
            <div>
              <p className="text-2xl font-bold text-text dark:text-dark-text">{stats[card.key] || 0}</p>
              <p className="text-xs text-text-secondary dark:text-dark-text-secondary">{card.label}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
