import { useState } from 'react';

const FORMATS = [
  { value: '', label: '全部格式' },
  { value: 'image', label: '圖片' },
  { value: 'video', label: '影片' },
  { value: 'carousel', label: '輪播' },
];

export default function AdFilters({ onFilter, hideEmpty, onToggleHideEmpty, activeOnly, onToggleActiveOnly, startDate, endDate, onDateChange }) {
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('');

  const handleSearch = () => {
    onFilter({ search, format });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleSearch();
  };

  return (
    <div className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-4 mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="搜尋廣告文案..."
          className="flex-1 min-w-48 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
        />
        <div className="flex gap-1">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              onClick={() => {
                setFormat(f.value);
                onFilter({ search, format: f.value });
              }}
              className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                format === f.value
                  ? 'bg-brand text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          onClick={handleSearch}
          className="bg-brand text-white px-4 py-2 rounded-[8px] text-sm hover:bg-brand-hover transition-colors"
        >
          搜尋
        </button>
      </div>

      {/* 日期範圍篩選 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0">投放日期：</span>
        <input type="date" value={startDate || ''} onChange={(e) => onDateChange('startDate', e.target.value)}
          className="border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-brand" />
        <span className="text-xs text-gray-400">~</span>
        <input type="date" value={endDate || ''} onChange={(e) => onDateChange('endDate', e.target.value)}
          className="border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-brand" />
        {(startDate || endDate) && (
          <button type="button" onClick={() => { onDateChange('startDate', ''); onDateChange('endDate', ''); }}
            className="text-xs text-gray-400 hover:text-red-500">清除日期</button>
        )}
      </div>

      <div className="flex items-center gap-4">
        <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
          <input type="checkbox" checked={hideEmpty} onChange={onToggleHideEmpty}
            className="w-3.5 h-3.5 rounded border-gray-300" />
          隱藏空廣告（無文案且無素材）
        </label>
        <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
          <input type="checkbox" checked={activeOnly} onChange={onToggleActiveOnly}
            className="w-3.5 h-3.5 rounded border-gray-300" />
          僅顯示活躍廣告
        </label>
      </div>
    </div>
  );
}
