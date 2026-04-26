import { useState, useEffect } from 'react';
import JobStatusCard from '../components/scraper/JobStatusCard';
import { useJob } from '../contexts/JobContext';
import { useFanPages } from '../hooks/useFanPages';
import { startScrape } from '../api/client';
import api from '../api/client';

/**
 * 計算「日曆日」差（而非 24 小時差）。
 * 例：抓取於 2026-04-18 23:30，現在是 2026-04-19 08:00 → 回 1，不是 0。
 * 兩個時間皆 truncate 成當地午夜後再算差，避開 timezone 干擾。
 */
function calendarDaysAgo(iso) {
  if (!iso) return 0;
  const then = new Date(iso);
  const now = new Date();
  const thenMidnight = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
  const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.round((nowMidnight - thenMidnight) / 86400000));
}

export default function ScraperPage() {
  const [urlInput, setUrlInput] = useState('');
  const [newPageName, setNewPageName] = useState('');
  const [newPageUrl, setNewPageUrl] = useState('');
  const [newPageGroupId, setNewPageGroupId] = useState(''); // 空字串 = 不分組
  const [newPageTagIds, setNewPageTagIds] = useState([]);
  const [newPageError, setNewPageError] = useState(null);
  const [isAddingPage, setIsAddingPage] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [submitError, setSubmitError] = useState(null);
  const [pageIdModal, setPageIdModal] = useState(null); // { pages: [...], pendingUrls: [...] }
  const [pageIdInputs, setPageIdInputs] = useState({});
  const [pageIdModalError, setPageIdModalError] = useState(null);
  const [isSavingPageIds, setIsSavingPageIds] = useState(false);
  // 全域狀態：任務輪詢 + 勾選粉專（切換路由不中斷、不遺失）
  const { job, setCurrentJobId, isRunning, selectedPages, setSelectedPages } = useJob();
  const { fanPages, refresh: refreshPages } = useFanPages();

  const [forceUpdate, setForceUpdate] = useState(false);
  const [scrapeSource, setScrapeSource] = useState('auto');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editMode, setEditMode] = useState('name'); // 'name' | 'url'

  // 群組
  const [groups, setGroups] = useState([]);
  const [activeGroupFilter, setActiveGroupFilter] = useState('all'); // 'all' | 'ungrouped' | groupId
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [showGroupManager, setShowGroupManager] = useState(false);
  const [assigningGroupFpId, setAssigningGroupFpId] = useState(null);

  // 最愛標籤
  const [favTags, setFavTags] = useState([]);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#3B82F6');
  const [showTagManager, setShowTagManager] = useState(false);
  const [activeTagFilter, setActiveTagFilter] = useState(null); // null = 不篩選, tagId = 篩選該標籤
  const [taggingFpId, setTaggingFpId] = useState(null);

  const TAG_COLORS = ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#F97316'];

  // selectedPages 已由 JobContext 內部持久化，此處不再重複

  // 載入群組和最愛標籤
  useEffect(() => {
    loadGroups();
    loadFavTags();
  }, []);

  const loadGroups = async () => {
    try {
      const { data } = await api.get('/fanpages/groups/list');
      setGroups(data.groups || []);
    } catch (e) { /* ignore */ }
  };

  const loadFavTags = async () => {
    try {
      const { data } = await api.get('/fanpages/favorite-tags/list');
      setFavTags(data.tags || []);
    } catch (e) { /* ignore */ }
  };

  // 篩選粉專
  const filteredFanPages = fanPages.filter((fp) => {
    // 群組篩選
    if (activeGroupFilter === 'ungrouped' && fp.group_id) return false;
    if (activeGroupFilter !== 'all' && activeGroupFilter !== 'ungrouped' && fp.group_id !== activeGroupFilter) return false;
    // 最愛標籤篩選
    if (activeTagFilter) {
      const tags = fp.favorite_tags || [];
      if (!tags.includes(activeTagFilter)) return false;
    }
    return true;
  });

  const togglePage = (url) => {
    setSelectedPages((prev) =>
      prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]
    );
  };

  const selectByTag = (tagId) => {
    const urls = fanPages
      .filter((fp) => (fp.favorite_tags || []).includes(tagId))
      .map((fp) => fp.page_url);
    setSelectedPages(urls);
  };

  // 判斷 URL 是否已有數字 Page ID
  const hasNumericId = (fp) => {
    if (fp.numeric_page_id) return true;
    const match = fp.page_url.match(/profile\.php\?id=(\d+)/);
    return !!match;
  };

  const doScrape = async (urls) => {
    try {
      const options = {};
      if (startDate) options.startDate = startDate;
      if (endDate) options.endDate = endDate;
      if (forceUpdate) options.forceUpdate = true;
      if (scrapeSource !== 'auto') options.source = scrapeSource;
      const { jobId } = await startScrape(urls, options);
      setCurrentJobId(jobId);
    } catch (err) {
      setSubmitError(err.response?.data?.error?.message || err.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    const manualUrls = urlInput.split('\n').map((u) => u.trim()).filter((u) => u.length > 0);
    const allUrls = [...new Set([...selectedPages, ...manualUrls])];
    if (allUrls.length === 0) {
      setSubmitError('請至少輸入一個粉絲頁網址或選擇已儲存的粉專');
      return;
    }

    // 檢查哪些粉專缺少數字 Page ID
    const needsPageId = fanPages.filter((fp) =>
      allUrls.includes(fp.page_url) && !hasNumericId(fp)
    );

    if (needsPageId.length > 0) {
      setPageIdModal({ pages: needsPageId, pendingUrls: allUrls });
      setPageIdInputs({});
      return;
    }

    await doScrape(allUrls);
  };

  // 從使用者輸入中抽取 Ad Library 用的 page id
  // 接受：純數字 / Ad Library URL（view_all_page_id=XXX）/ profile.php?id=XXX
  const extractPageIdFromInput = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return s;
    const m1 = s.match(/[?&]view_all_page_id=(\d+)/);
    if (m1) return m1[1];
    const m2 = s.match(/[?&]id=(\d+)/);
    if (m2) return m2[1];
    const m3 = s.match(/\/(\d{8,})(?:\/?|$)/);
    if (m3) return m3[1];
    return null;
  };

  const handleSavePageIds = async () => {
    setPageIdModalError(null);

    // 1. 前端驗證：格式 + 同批重複
    //    輸入可以是純數字、Ad Library URL、或 profile.php URL；這裡先抽出 id
    const entries = pageIdModal.pages.map((fp) => ({
      fp,
      raw: (pageIdInputs[fp.id] || '').trim(),
      id: extractPageIdFromInput(pageIdInputs[fp.id]),
    }));

    const invalid = entries.filter((e) => e.raw && !e.id);
    if (invalid.length > 0) {
      setPageIdModalError(
        `以下粉專的輸入無法解析出 Page ID（請貼 Ad Library URL 或純數字）：${invalid.map((e) => e.fp.page_name || e.fp.page_url).join('、')}`
      );
      return;
    }

    const filled = entries.filter((e) => e.id);
    if (filled.length === 0) {
      setPageIdModalError('請至少填入一個 Page ID，或點「跳過，直接抓取」');
      return;
    }

    // 2. 同批重複檢查
    const seen = new Map();
    const dupes = [];
    for (const e of filled) {
      if (seen.has(e.id)) {
        dupes.push({ id: e.id, names: [seen.get(e.id), e.fp.page_name || e.fp.page_url] });
      } else {
        seen.set(e.id, e.fp.page_name || e.fp.page_url);
      }
    }
    if (dupes.length > 0) {
      setPageIdModalError(
        `發現重複的 Page ID：${dupes.map((d) => `「${d.id}」(${d.names.join(' / ')})`).join('；')}。請確認各粉專的 Page ID 正確，同一 ID 不可重複。`
      );
      return;
    }

    // 3. 逐筆 PATCH，單筆失敗不中斷，收集錯誤回報
    setIsSavingPageIds(true);
    const failed = [];
    for (const e of filled) {
      try {
        await api.patch(`/fanpages/${e.fp.id}`, {
          numeric_page_id: e.id,
          page_url: `https://www.facebook.com/profile.php?id=${e.id}`,
        });
      } catch (err) {
        const msg = err.response?.data?.error?.message || err.message || '未知錯誤';
        failed.push({ name: e.fp.page_name || e.fp.page_url, msg });
      }
    }
    setIsSavingPageIds(false);

    if (failed.length > 0) {
      setPageIdModalError(
        `部分粉專儲存失敗：\n` + failed.map((f) => `・${f.name}：${f.msg}`).join('\n')
      );
      return;
    }

    await refreshPages();
    const urls = pageIdModal.pendingUrls.map((url) => {
      const fp = pageIdModal.pages.find((p) => p.page_url === url);
      const id = fp ? extractPageIdFromInput(pageIdInputs[fp.id]) : null;
      if (id) {
        // 使用 Ad Library URL 作為爬蟲輸入；後端 extractNumericIdFromUrl 會直接取到 view_all_page_id
        return `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&is_targeted_country=false&view_all_page_id=${id}&search_type=page&media_type=all`;
      }
      return url;
    });
    setPageIdModal(null);
    await doScrape(urls);
  };

  // 新增粉絲頁（含群組、標籤）
  const handleAddFanPage = async () => {
    setNewPageError(null);
    const url = newPageUrl.trim();
    if (!url) {
      setNewPageError('請填入粉專網址');
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      setNewPageError('粉專網址必須以 http:// 或 https:// 開頭');
      return;
    }
    setIsAddingPage(true);
    try {
      // 1. 建立粉專
      const { data: created } = await api.post('/fanpages', {
        pageUrl: url,
        pageName: newPageName.trim() || undefined,
      });

      // 2. 若有指定群組或標籤，PATCH 補上
      const updates = {};
      if (newPageGroupId) updates.group_id = newPageGroupId;
      if (newPageTagIds.length > 0) {
        updates.favorite_tags = newPageTagIds;
        updates.is_favorite = true;
      }
      if (Object.keys(updates).length > 0 && created?.id) {
        await api.patch(`/fanpages/${created.id}`, updates);
      }

      // 3. 重置表單
      setNewPageName('');
      setNewPageUrl('');
      setNewPageGroupId('');
      setNewPageTagIds([]);
      await refreshPages();
    } catch (err) {
      setNewPageError(err.response?.data?.error?.message || err.message || '新增失敗');
    } finally {
      setIsAddingPage(false);
    }
  };

  // 最愛標籤 toggle
  const handleToggleTag = async (fp, tagId) => {
    const current = fp.favorite_tags || [];
    const next = current.includes(tagId)
      ? current.filter((t) => t !== tagId)
      : [...current, tagId];
    const isFav = next.length > 0;
    await api.patch(`/fanpages/${fp.id}`, { favorite_tags: next, is_favorite: isFav });
    refreshPages();
  };

  const handleDeleteFanPage = async (fp) => {
    if (!confirm(`確定要刪除「${fp.page_name || fp.page_url}」？所有相關廣告也會一起刪除。`)) return;
    await api.delete(`/fanpages/${fp.id}`);
    setSelectedPages((prev) => prev.filter((u) => u !== fp.page_url));
    refreshPages();
  };

  // 群組 CRUD
  const handleCreateGroup = async () => {
    if (!newGroupName.trim()) return;
    await api.post('/fanpages/groups', { name: newGroupName.trim() });
    setNewGroupName('');
    loadGroups();
  };

  const handleUpdateGroup = async (id) => {
    if (!editGroupName.trim()) return;
    await api.patch(`/fanpages/groups/${id}`, { name: editGroupName.trim() });
    setEditingGroupId(null);
    loadGroups();
  };

  const handleDeleteGroup = async (id) => {
    if (!confirm('確定刪除此群組？粉專不會被刪除，只會變成未分類。')) return;
    await api.delete(`/fanpages/groups/${id}`);
    if (activeGroupFilter === id) setActiveGroupFilter('all');
    loadGroups();
    refreshPages();
  };

  const handleAssignGroup = async (fpId, groupId) => {
    await api.patch(`/fanpages/${fpId}`, { group_id: groupId || null });
    setAssigningGroupFpId(null);
    refreshPages();
  };

  // 最愛標籤 CRUD
  const handleCreateTag = async () => {
    if (!newTagName.trim()) return;
    await api.post('/fanpages/favorite-tags', { name: newTagName.trim(), color: newTagColor });
    setNewTagName('');
    setNewTagColor('#3B82F6');
    loadFavTags();
  };

  const handleDeleteTag = async (tagId) => {
    if (!confirm('確定刪除此標籤？相關粉專會取消該標籤。')) return;
    // 移除所有粉專上的此標籤
    for (const fp of fanPages) {
      const tags = fp.favorite_tags || [];
      if (tags.includes(tagId)) {
        const next = tags.filter((t) => t !== tagId);
        await api.patch(`/fanpages/${fp.id}`, { favorite_tags: next, is_favorite: next.length > 0 });
      }
    }
    await api.delete(`/fanpages/favorite-tags/${tagId}`);
    if (activeTagFilter === tagId) setActiveTagFilter(null);
    loadFavTags();
    refreshPages();
  };

  // 編輯名稱完成
  const handleEditNameDone = async (fp) => {
    if (editName.trim() && editName.trim() !== fp.page_name) {
      await api.patch(`/fanpages/${fp.id}`, { page_name: editName.trim() });
    }
    setEditingId(null);
    setEditMode('name');
    refreshPages();
  };

  // 編輯網址完成
  const handleEditUrlDone = async (fp) => {
    if (editUrl.trim() && editUrl.trim() !== fp.page_url) {
      await api.patch(`/fanpages/${fp.id}`, { page_url: editUrl.trim() });
    }
    setEditingId(null);
    setEditMode('name');
    refreshPages();
  };

  const getGroupName = (groupId) => {
    const g = groups.find((gr) => gr.id === groupId);
    return g ? g.name : '';
  };

  const getTagById = (tagId) => favTags.find((t) => t.id === tagId);

  return (
    <div>
      <h2 className="text-lg font-bold text-text dark:text-dark-text mb-4">爬蟲</h2>

      <form onSubmit={handleSubmit} className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-6 space-y-4">

        {/* 群組管理 + 最愛標籤管理 */}
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setShowGroupManager(!showGroupManager)}
            className="text-xs px-2 py-1 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">
            {showGroupManager ? '收起群組管理' : '群組管理'}
          </button>
          <button type="button" onClick={() => setShowTagManager(!showTagManager)}
            className="text-xs px-2 py-1 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">
            {showTagManager ? '收起標籤管理' : '最愛標籤管理'}
          </button>
        </div>

        {/* 群組管理面板 */}
        {showGroupManager && (
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 space-y-2">
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">粉專群組</label>
            <div className="space-y-1">
              {groups.map((g) => (
                <div key={g.id} className="flex items-center gap-2 text-sm">
                  {editingGroupId === g.id ? (
                    <>
                      <input type="text" value={editGroupName} onChange={(e) => setEditGroupName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleUpdateGroup(g.id); if (e.key === 'Escape') setEditingGroupId(null); }}
                        autoFocus
                        className="flex-1 border border-blue-400 rounded px-2 py-0.5 text-sm bg-white dark:bg-gray-600 text-text dark:text-dark-text focus:outline-none" />
                      <button type="button" onClick={() => handleUpdateGroup(g.id)} className="text-xs text-blue-600 hover:underline">儲存</button>
                      <button type="button" onClick={() => setEditingGroupId(null)} className="text-xs text-gray-400 hover:underline">取消</button>
                    </>
                  ) : (
                    <>
                      <span className="flex-1 text-gray-700 dark:text-gray-300">{g.name}</span>
                      <button type="button" onClick={() => { setEditingGroupId(g.id); setEditGroupName(g.name); }}
                        className="text-xs text-gray-400 hover:text-blue-500">編輯</button>
                      <button type="button" onClick={() => handleDeleteGroup(g.id)}
                        className="text-xs text-gray-400 hover:text-red-500">刪除</button>
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input type="text" value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="新群組名稱" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleCreateGroup(); } }}
                className="flex-1 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-brand" />
              <button type="button" onClick={handleCreateGroup} disabled={!newGroupName.trim()}
                className="text-xs bg-gray-600 text-white px-3 py-1 rounded hover:bg-gray-700 disabled:opacity-50">新增</button>
            </div>
          </div>
        )}

        {/* 最愛標籤管理面板 */}
        {showTagManager && (
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 space-y-2">
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">最愛分類標籤</label>
            <div className="space-y-1">
              {favTags.map((tag) => (
                <div key={tag.id} className="flex items-center gap-2 text-sm">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: tag.color }} />
                  <span className="flex-1 text-gray-700 dark:text-gray-300">{tag.name}</span>
                  <span className="text-xs text-gray-400">
                    {fanPages.filter((fp) => (fp.favorite_tags || []).includes(tag.id)).length} 個粉專
                  </span>
                  <button type="button" onClick={() => handleDeleteTag(tag.id)}
                    className="text-xs text-gray-400 hover:text-red-500">刪除</button>
                </div>
              ))}
            </div>
            <div className="flex gap-2 items-center">
              <input type="text" value={newTagName} onChange={(e) => setNewTagName(e.target.value)}
                placeholder="新標籤名稱（例如：每週更新、重點關注）"
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleCreateTag(); } }}
                className="flex-1 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-brand" />
              <div className="flex gap-1">
                {TAG_COLORS.map((c) => (
                  <button key={c} type="button" onClick={() => setNewTagColor(c)}
                    className={`w-5 h-5 rounded-full border-2 ${newTagColor === c ? 'border-gray-900 dark:border-white' : 'border-transparent'}`}
                    style={{ backgroundColor: c }} />
                ))}
              </div>
              <button type="button" onClick={handleCreateTag} disabled={!newTagName.trim()}
                className="text-xs bg-gray-600 text-white px-3 py-1 rounded hover:bg-gray-700 disabled:opacity-50">新增</button>
            </div>
          </div>
        )}

        {/* 篩選列：群組 + 最愛標籤 */}
        {(groups.length > 0 || favTags.length > 0) && fanPages.length > 0 && (
          <div className="space-y-2">
            {groups.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0">群組：</span>
                <button type="button" onClick={() => setActiveGroupFilter('all')}
                  className={`px-2 py-0.5 rounded text-xs border transition-colors ${activeGroupFilter === 'all' ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}>
                  全部
                </button>
                <button type="button" onClick={() => setActiveGroupFilter('ungrouped')}
                  className={`px-2 py-0.5 rounded text-xs border transition-colors ${activeGroupFilter === 'ungrouped' ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}>
                  未分類
                </button>
                {groups.map((g) => (
                  <button key={g.id} type="button" onClick={() => setActiveGroupFilter(g.id)}
                    className={`px-2 py-0.5 rounded text-xs border transition-colors ${activeGroupFilter === g.id ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}>
                    {g.name}
                  </button>
                ))}
              </div>
            )}
            {favTags.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0">標籤：</span>
                <button type="button" onClick={() => setActiveTagFilter(null)}
                  className={`px-2 py-0.5 rounded text-xs border transition-colors ${!activeTagFilter ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}>
                  全部
                </button>
                {favTags.map((tag) => (
                  <button key={tag.id} type="button" onClick={() => setActiveTagFilter(activeTagFilter === tag.id ? null : tag.id)}
                    className={`px-2 py-0.5 rounded text-xs border transition-colors flex items-center gap-1 ${activeTagFilter === tag.id ? 'text-white border-transparent' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'}`}
                    style={activeTagFilter === tag.id ? { backgroundColor: tag.color, borderColor: tag.color } : {}}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeTagFilter === tag.id ? '#fff' : tag.color }} />
                    {tag.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 一鍵選取 */}
        {favTags.length > 0 && fanPages.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-500 dark:text-gray-400">一鍵選取：</span>
            {favTags.map((tag) => {
              const count = fanPages.filter((fp) => (fp.favorite_tags || []).includes(tag.id)).length;
              if (count === 0) return null;
              return (
                <button key={tag.id} type="button" onClick={() => selectByTag(tag.id)}
                  className="text-xs px-2 py-0.5 rounded-full border transition-colors hover:opacity-80"
                  style={{ borderColor: tag.color, color: tag.color }}>
                  {tag.name} ({count})
                </button>
              );
            })}
          </div>
        )}

        {/* 已儲存粉專 */}
        {fanPages.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs text-gray-500 dark:text-gray-400">
                已儲存的粉專 ({filteredFanPages.length}/{fanPages.length})
                {selectedPages.length > 0 && (
                  <span className="ml-1 text-brand dark:text-brand">
                    ，已選 {selectedPages.length}
                  </span>
                )}
              </label>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => {
                  const urls = filteredFanPages.map((fp) => fp.page_url);
                  setSelectedPages((prev) => [...new Set([...prev, ...urls])]);
                }}
                  disabled={isRunning}
                  className="text-xs text-brand dark:text-brand hover:underline">
                  {activeGroupFilter !== 'all' || activeTagFilter ? '全選目前篩選' : '全選'}
                </button>
                <button type="button" onClick={() => {
                  if (activeGroupFilter !== 'all' || activeTagFilter) {
                    const urlsToRemove = new Set(filteredFanPages.map((fp) => fp.page_url));
                    setSelectedPages((prev) => prev.filter((u) => !urlsToRemove.has(u)));
                  } else {
                    setSelectedPages([]);
                  }
                }}
                  disabled={isRunning}
                  className="text-xs text-gray-400 dark:text-gray-500 hover:underline">
                  {activeGroupFilter !== 'all' || activeTagFilter ? '取消目前篩選' : '全部取消'}
                </button>
              </div>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {filteredFanPages.map((fp) => (
                <div key={fp.id} className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-gray-50 dark:hover:bg-gray-700">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedPages.includes(fp.page_url)}
                      onChange={() => togglePage(fp.page_url)}
                      disabled={isRunning}
                      className="w-4 h-4 rounded border-gray-300 shrink-0"
                    />

                    {/* 名稱 / 網址 編輯 */}
                    {editingId === fp.id && editMode === 'name' ? (
                      <input type="text" value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => handleEditNameDone(fp)}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setEditingId(null); setEditMode('name'); } }}
                        autoFocus
                        className="text-sm border border-blue-400 rounded px-1 py-0.5 bg-white dark:bg-gray-600 text-text dark:text-dark-text w-48 focus:outline-none" />
                    ) : editingId === fp.id && editMode === 'url' ? (
                      <input type="text" value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        onBlur={() => handleEditUrlDone(fp)}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setEditingId(null); setEditMode('name'); } }}
                        autoFocus
                        className="text-sm border border-orange-400 rounded px-1 py-0.5 bg-white dark:bg-gray-600 text-text dark:text-dark-text flex-1 focus:outline-none" />
                    ) : (
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm text-gray-700 dark:text-gray-300 truncate cursor-pointer hover:text-brand"
                          onClick={() => { setEditingId(fp.id); setEditMode('name'); setEditName(fp.page_name || fp.page_url); }}
                          title="點擊可編輯名稱">
                          {fp.page_name || fp.page_url}
                        </span>
                        <span className="text-xs text-gray-400 truncate cursor-pointer hover:text-orange-500"
                          onClick={() => { setEditingId(fp.id); setEditMode('url'); setEditUrl(fp.page_url); }}
                          title="點擊可編輯網址">
                          {fp.page_url}
                        </span>
                      </div>
                    )}

                    {/* 群組標籤 */}
                    {fp.group_id && (
                      <span className="text-xs bg-gray-200 dark:bg-gray-600 text-gray-600 dark:text-gray-300 px-1.5 py-0.5 rounded shrink-0">
                        {getGroupName(fp.group_id)}
                      </span>
                    )}

                    {/* 最愛標籤 dots */}
                    {(fp.favorite_tags || []).length > 0 && (
                      <div className="flex gap-0.5 shrink-0">
                        {(fp.favorite_tags || []).map((tagId) => {
                          const tag = getTagById(tagId);
                          return tag ? (
                            <span key={tagId} className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tag.color }} title={tag.name} />
                          ) : null;
                        })}
                      </div>
                    )}

                    {/* 抓取時間：以「日曆日」差計算（而非 24 小時差），跨日必定 +1 */}
                    <span className={`text-xs shrink-0 px-1.5 py-0.5 rounded ${
                      fp.last_scraped_at
                        ? (() => {
                            const days = calendarDaysAgo(fp.last_scraped_at);
                            if (days <= 3) return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
                            if (days <= 7) return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400';
                            return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
                          })()
                        : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                    }`}>
                      {fp.last_scraped_at
                        ? (() => {
                            const days = calendarDaysAgo(fp.last_scraped_at);
                            const dateStr = new Date(fp.last_scraped_at).toLocaleDateString('zh-TW');
                            if (days === 0) return `今天 ${dateStr}`;
                            if (days === 1) return `昨天 ${dateStr}`;
                            return `${days} 天前 ${dateStr}`;
                          })()
                        : '尚未抓取'
                      }
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    {/* 指派群組 */}
                    {assigningGroupFpId === fp.id ? (
                      <div className="flex items-center gap-1">
                        <select value={fp.group_id || ''} onChange={(e) => handleAssignGroup(fp.id, e.target.value)}
                          className="text-xs border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded px-1 py-0.5 focus:outline-none">
                          <option value="">未分類</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>{g.name}</option>
                          ))}
                        </select>
                        <button type="button" onClick={() => setAssigningGroupFpId(null)} className="text-xs text-gray-400">x</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setAssigningGroupFpId(fp.id)}
                        className="p-1 text-gray-300 dark:text-gray-600 hover:text-blue-500" title="指派群組">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z" />
                        </svg>
                      </button>
                    )}

                    {/* 最愛標籤選擇 */}
                    {favTags.length > 0 && (
                      taggingFpId === fp.id ? (
                        <div className="flex items-center gap-1">
                          {favTags.map((tag) => {
                            const active = (fp.favorite_tags || []).includes(tag.id);
                            return (
                              <button key={tag.id} type="button" onClick={() => handleToggleTag(fp, tag.id)}
                                className={`w-5 h-5 rounded-full border-2 transition-all ${active ? 'border-gray-900 dark:border-white scale-110' : 'border-transparent opacity-50 hover:opacity-100'}`}
                                style={{ backgroundColor: tag.color }}
                                title={tag.name} />
                            );
                          })}
                          <button type="button" onClick={() => setTaggingFpId(null)} className="text-xs text-gray-400 ml-1">x</button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setTaggingFpId(fp.id)}
                          className={`p-1 rounded ${(fp.favorite_tags || []).length > 0 ? 'text-yellow-500' : 'text-gray-300 dark:text-gray-600'} hover:text-yellow-500`}
                          title="管理最愛標籤">
                          <svg className="w-4 h-4" fill={(fp.favorite_tags || []).length > 0 ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                              d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                          </svg>
                        </button>
                      )
                    )}

                    <button type="button" onClick={() => handleDeleteFanPage(fp)}
                      className="p-1 text-gray-300 dark:text-gray-600 hover:text-red-500" title="刪除粉專">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 新增粉專 */}
        <div className="border-t border-border dark:border-dark-border pt-4">
          <label className="block text-xs text-gray-500 dark:text-gray-400 mb-2">新增粉絲頁</label>
          <div className="flex gap-2 mb-2">
            <input type="text" value={newPageName} onChange={(e) => setNewPageName(e.target.value)}
              disabled={isAddingPage}
              placeholder="自訂名稱（例如：Nike 台灣）"
              className="w-48 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50" />
            <input type="text" value={newPageUrl} onChange={(e) => setNewPageUrl(e.target.value)}
              disabled={isAddingPage}
              placeholder="https://www.facebook.com/pagename"
              className="flex-1 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50" />
            <button type="button" disabled={!newPageUrl.trim() || isAddingPage}
              onClick={handleAddFanPage}
              className="bg-gray-600 text-white px-3 py-2 rounded-lg text-sm hover:bg-gray-700 disabled:opacity-50 transition-colors whitespace-nowrap">
              {isAddingPage ? '新增中…' : '新增'}
            </button>
          </div>

          {/* 群組與標籤選擇 */}
          <div className="flex flex-wrap items-start gap-4 mb-2">
            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">群組：</label>
              <select value={newPageGroupId} onChange={(e) => setNewPageGroupId(e.target.value)}
                disabled={isAddingPage}
                className="border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-50">
                <option value="">未分組</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </div>

            <div className="flex items-start gap-2 flex-1 min-w-[200px]">
              <label className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap pt-1">標籤：</label>
              <div className="flex flex-wrap gap-1">
                {favTags.length === 0 && (
                  <span className="text-xs text-gray-400 dark:text-gray-500 pt-1">尚無標籤，可於上方「最愛標籤管理」新增</span>
                )}
                {favTags.map((t) => {
                  const selected = newPageTagIds.includes(t.id);
                  return (
                    <button key={t.id} type="button" disabled={isAddingPage}
                      onClick={() => setNewPageTagIds((prev) =>
                        prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                      )}
                      className={`text-xs px-2 py-1 rounded border transition-colors disabled:opacity-50 ${selected ? 'text-white' : 'text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-700'}`}
                      style={selected
                        ? { backgroundColor: t.color, borderColor: t.color }
                        : { borderColor: t.color }}>
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {newPageError && (
            <p className="text-xs text-red-600 dark:text-red-400 mb-2">{newPageError}</p>
          )}

          <details className="text-xs text-gray-400 dark:text-gray-500">
            <summary className="cursor-pointer hover:text-gray-600 dark:hover:text-gray-300">批次新增（每行一個 URL）</summary>
            <textarea value={urlInput} onChange={(e) => setUrlInput(e.target.value)}
              placeholder={'https://www.facebook.com/pagename1\nhttps://www.facebook.com/pagename2'}
              rows={3} disabled={isRunning}
              className="w-full mt-2 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand" />
            <p className="mt-1">批次新增的粉專會以 URL 作為暫時名稱，抓取後自動更新為 Facebook 上的名稱。批次新增目前不支援同時指定群組與標籤，新增後請於列表中逐一指派。</p>
          </details>
        </div>

        {/* 日期 */}
        <div className="flex gap-4">
          <div>
            <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">開始日期</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} disabled={isRunning}
              className="border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">結束日期</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} disabled={isRunning}
              className="border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm" />
          </div>
        </div>

        {/* 強制更新 */}
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={forceUpdate} onChange={(e) => setForceUpdate(e.target.checked)} disabled={isRunning}
              className="w-4 h-4 rounded border-gray-300" />
            <span className="text-sm text-gray-600 dark:text-gray-400">強制更新已存在的廣告</span>
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-400 dark:text-gray-500">抓取來源：</span>
            {[
              { value: 'auto', label: '自動（Apify）' },
              { value: 'apify', label: 'Apify' },
            ].map((s) => (
              <button key={s.value} type="button" onClick={() => setScrapeSource(s.value)} disabled={isRunning}
                className={`text-xs px-2 py-1 rounded-[8px] border transition-colors ${
                  scrapeSource === s.value ? 'bg-brand text-white border-brand' : 'bg-surface dark:bg-dark-surface text-text-secondary border-border dark:border-dark-border'
                }`}>{s.label}</button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" disabled={isRunning}
            className={`text-white px-6 py-2 rounded-lg text-sm font-medium disabled:opacity-50 transition-colors ${
              forceUpdate ? 'bg-orange-600 hover:bg-orange-700' : 'bg-brand hover:bg-brand-hover'
            }`}>
            {isRunning ? '執行中...' : forceUpdate ? '強制更新抓取' : '開始抓取'}
          </button>
          {selectedPages.length > 0 && (
            <span className="text-xs text-gray-500 dark:text-gray-400">已選 {selectedPages.length} 個粉專</span>
          )}
        </div>
      </form>

      {submitError && (
        <div className="mt-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-700 dark:text-red-400">{submitError}</p>
        </div>
      )}

      <JobStatusCard job={job} />

      {/* Page ID 設定 Modal */}
      {pageIdModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-surface dark:bg-dark-surface rounded-[12px] max-w-lg w-full max-h-[90vh] flex flex-col">
            {/* Header：固定不滾動 */}
            <div className="p-6 pb-3 border-b border-border dark:border-dark-border">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-bold text-text dark:text-dark-text">需要設定 Page ID</h3>
                <span className="text-xs text-text-secondary dark:text-dark-text-secondary">
                  共 {pageIdModal.pages.length} 個粉專
                </span>
              </div>
              <div className="text-xs text-text-secondary dark:text-dark-text-secondary space-y-2">
                <p>
                  以下粉專的網址不含數字 Page ID，Ad Library 爬蟲無法直接定位。設定一次即可，之後不需再做。
                </p>
                <details className="bg-page dark:bg-dark-bg rounded-[8px] p-3 border border-border dark:border-dark-border">
                  <summary className="font-medium text-text dark:text-dark-text cursor-pointer select-none">取得方式（擇一，點此展開）</summary>
                  <ol className="list-decimal list-inside space-y-1 leading-relaxed mt-2">
                    <li>
                      <span className="font-medium">廣告檔案庫網址（唯一可靠方式）</span>：點「開啟粉專」→ 頁面右下「資訊透明度」→「查看這個粉絲專頁的廣告」→ 網址列 <code className="bg-surface dark:bg-dark-surface px-1 rounded">view_all_page_id=</code> 後的數字。這就是 Ad Library 的 Page ID。
                    </li>
                    <li>
                      <span className="font-medium text-red-600 dark:text-red-400">注意</span>：<code className="bg-surface dark:bg-dark-surface px-1 rounded">facebook.com/profile.php?id=數字</code> 這個數字是「使用者 / Profile ID」，<span className="font-medium">不一定等於 Ad Library 的 Page ID</span>，兩者常常不同。請務必走方式 1。
                    </li>
                    <li>
                      <span className="font-medium">資訊透明度</span>：部分粉專會顯示「粉絲專頁編號」欄位，但並非所有粉專都有，若找不到請用方式 1。
                    </li>
                  </ol>
                </details>
              </div>
            </div>

            {/* Body：可滾動 */}
            <div className="flex-1 overflow-y-auto px-6 py-3">
              <div className="space-y-3">
                {pageIdModal.pages.map((fp, idx) => (
                  <div key={fp.id} className="bg-page dark:bg-dark-bg rounded-[8px] p-3">
                    <div className="flex items-center justify-between mb-2 gap-2">
                      <span className="text-sm text-text dark:text-dark-text font-medium truncate">
                        <span className="text-text-secondary dark:text-dark-text-secondary mr-1">{idx + 1}.</span>
                        {fp.page_name || fp.page_url}
                      </span>
                      <a href={fp.page_url} target="_blank" rel="noopener noreferrer"
                        className="text-xs text-brand hover:underline shrink-0">開啟粉專</a>
                    </div>
                    <input
                      type="text"
                      placeholder="貼 Ad Library 網址或純數字 Page ID"
                      value={pageIdInputs[fp.id] || ''}
                      onChange={(e) => setPageIdInputs((prev) => ({ ...prev, [fp.id]: e.target.value }))}
                      disabled={isSavingPageIds}
                      className="w-full border border-border dark:border-dark-border bg-surface dark:bg-dark-surface text-text dark:text-dark-text rounded-[8px] px-3 py-2 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-50"
                    />
                    {pageIdInputs[fp.id] && extractPageIdFromInput(pageIdInputs[fp.id]) && (
                      <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        已解析 Page ID：{extractPageIdFromInput(pageIdInputs[fp.id])}
                      </div>
                    )}
                    {pageIdInputs[fp.id] && !extractPageIdFromInput(pageIdInputs[fp.id]) && (
                      <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                        無法解析 — 請貼含 view_all_page_id= 的 Ad Library 網址，或純數字
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Footer：固定不滾動 */}
            <div className="p-6 pt-3 border-t border-border dark:border-dark-border">
              {pageIdModalError && (
                <div className="mb-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-[8px] p-2 whitespace-pre-line">
                  {pageIdModalError}
                </div>
              )}
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => { setPageIdModal(null); setPageIdModalError(null); }}
                  disabled={isSavingPageIds}
                  className="text-xs text-text-secondary hover:underline disabled:opacity-50">取消</button>
                <div className="flex gap-2">
                  <button type="button"
                    onClick={() => { setPageIdModal(null); setPageIdModalError(null); doScrape(pageIdModal.pendingUrls); }}
                    disabled={isSavingPageIds}
                    className="text-xs text-text-secondary hover:underline disabled:opacity-50">跳過，直接抓取</button>
                  <button type="button" onClick={handleSavePageIds}
                    disabled={isSavingPageIds}
                    className="bg-brand text-white px-4 py-2 rounded-[8px] text-sm hover:bg-brand-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                    {isSavingPageIds ? '儲存中…' : '儲存並開始抓取'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
