import { useState } from 'react';

export default function ScrapeForm({ onSubmit, disabled }) {
  const [pageUrl, setPageUrl] = useState('');
  const [count, setCount] = useState(20);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!pageUrl.trim()) return;
    onSubmit({ pageUrl: pageUrl.trim(), count });
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow-sm border border-border p-6">
      <h3 className="text-sm font-semibold text-gray-700 mb-4">新增爬蟲任務</h3>
      <div className="space-y-4">
        <div>
          <label className="block text-xs text-gray-500 mb-1">Facebook 粉絲頁網址</label>
          <input
            type="url"
            value={pageUrl}
            onChange={(e) => setPageUrl(e.target.value)}
            placeholder="https://www.facebook.com/pagename"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            required
            disabled={disabled}
          />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">抓取數量</label>
          <input
            type="number"
            value={count}
            onChange={(e) => setCount(parseInt(e.target.value, 10) || 20)}
            min={1}
            max={100}
            className="w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            disabled={disabled}
          />
        </div>
        <button
          type="submit"
          disabled={disabled || !pageUrl.trim()}
          className="bg-blue-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {disabled ? '執行中...' : '開始抓取'}
        </button>
      </div>
    </form>
  );
}
