import { useState, useEffect } from 'react';

const STATUS_MAP = {
  pending: { label: '等待中', color: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' },
  scraping: { label: '抓取中', color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' },
  deduplicating: { label: '比對中', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' },
  writing: { label: '寫入中', color: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400' },
  backing_up_media: { label: '備份素材', color: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400' },
  complete: { label: '完成', color: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' },
  error: { label: '錯誤', color: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
};

const STEPS = ['scraping', 'deduplicating', 'writing', 'backing_up_media', 'complete'];

const SOURCE_LABEL = {
  meta_api: 'Meta API',
  apify: 'Apify',
};

function DebugPanel({ debug, meta }) {
  const [open, setOpen] = useState(false);
  if (!debug && !meta) return null;

  const pages = debug?.pages || [];
  const source = debug?.source ? SOURCE_LABEL[debug.source] || debug.source : null;

  return (
    <div className="mt-3 border border-border dark:border-dark-border rounded-lg">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/40 rounded-lg"
      >
        <span>抓取除錯資訊{source ? `（來源：${source}）` : ''}</span>
        <span>{open ? '收合 ▲' : '展開 ▼'}</span>
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3">
          {meta && (
            <div className="text-xs bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded p-2">
              <p className="font-semibold text-blue-800 dark:text-blue-300 mb-1">
                Meta API fallback 前摘要（total: {meta.total ?? 0}）
              </p>
              {meta.error && (
                <p className="text-red-600 dark:text-red-400 break-all">錯誤：{meta.error}</p>
              )}
              {meta.debug?.pages?.map((p, i) => (
                <div key={i} className="mt-1">
                  <p className="text-gray-700 dark:text-gray-200 break-all">粉專：{p.pageUrl}</p>
                  <p className="text-gray-600 dark:text-gray-400">
                    raw={p.rawCount ?? 0}, 日期後={p.afterDateFilter ?? 0}, 空={p.emptyCount ?? 0}, 移除={p.removedCount ?? 0}, 最終={p.finalCount ?? 0}, strategy={p.strategy || 'n/a'}
                  </p>
                  {p.errors?.length > 0 && (
                    <ul className="list-disc list-inside text-red-600 dark:text-red-400">
                      {p.errors.map((e, j) => (
                        <li key={j} className="break-all">
                          {e.stage || e.errorType}（code {e.errorCode ?? '?'}）：{e.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {pages.map((p, i) => (
            <div key={i} className="text-xs">
              <p className="text-gray-700 dark:text-gray-200 break-all font-medium">粉專：{p.pageUrl}</p>
              <p className="text-gray-600 dark:text-gray-400">
                原始筆數 (raw)：<span className="font-mono">{p.rawCount ?? 0}</span>
                {' · '}日期篩選後：<span className="font-mono">{p.afterDateFilter ?? 0}</span>
                {' · '}空廣告濾除：<span className="font-mono">{p.emptyCount ?? 0}</span>
                {' · '}被移除廣告濾除：<span className="font-mono">{p.removedCount ?? 0}</span>
                {' · '}最終寫入：<span className="font-mono">{p.finalCount ?? 0}</span>
              </p>
              {p.strategy && (
                <p className="text-gray-500 dark:text-gray-500">策略：{p.strategy}</p>
              )}
              {p.runUrl && (
                <p>
                  <a
                    href={p.runUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand hover:underline break-all"
                  >
                    Apify Run 紀錄
                  </a>
                  {p.actorId && (
                    <span className="ml-2 text-gray-500">actor: {p.actorId}</span>
                  )}
                </p>
              )}
              {p.resolvedPageId && (
                <p className="text-gray-600 dark:text-gray-400">
                  解析 Page ID：<span className="font-mono">{p.resolvedPageId}</span>
                  <span className="text-gray-500 ml-2">({p.resolveSource})</span>
                  {p.pageIdUpdated && (
                    <span className="text-green-600 dark:text-green-400 ml-2">
                      ← 由 {p.pageIdUpdated.from || '(空)'} 自動更新
                    </span>
                  )}
                </p>
              )}
              {p.actorError && (
                <div className="mt-1 text-[11px] bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded p-2 text-red-700 dark:text-red-400">
                  <p className="font-semibold">Actor 回報錯誤</p>
                  {p.actorError.error && <p className="break-all">error: {p.actorError.error}</p>}
                  {p.actorError.errorDescription && <p className="break-all">desc: {p.actorError.errorDescription}</p>}
                  {p.actorError.url && <p className="break-all">url: {p.actorError.url}</p>}
                </div>
              )}
              {p.urlResults && p.urlResults.length > 0 && (
                <details className="mt-1 text-[11px] text-gray-600 dark:text-gray-300">
                  <summary className="cursor-pointer font-medium">
                    各國 URL 個別結果（{p.totalUrlsQueried ?? p.urlResults.length} 個，raw={p.totalRawItems ?? 0}，錯誤={p.totalErrorPayloads ?? 0}）
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {p.urlResults.map((r, k) => {
                      const isErr = r.status && r.status.startsWith('error');
                      const countryMatch = r.url.match(/[?&]country=([A-Z]+)/);
                      const country = countryMatch ? countryMatch[1] : '?';
                      return (
                        <li key={k} className={`break-all ${isErr ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          [{country}] {r.status}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
              {(p.sampleKeys || p.sampleFirst) && (
                <details className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  <summary className="cursor-pointer">原始回傳樣本（第 1 筆）</summary>
                  {p.sampleFirst && (
                    <pre className="mt-1 whitespace-pre-wrap break-all bg-gray-50 dark:bg-gray-800 p-2 rounded">
{JSON.stringify(p.sampleFirst, null, 2)}
                    </pre>
                  )}
                  {p.sampleKeys && (
                    <p className="mt-1 break-all">top keys: {p.sampleKeys.join(', ')}</p>
                  )}
                  {p.sampleSnapshotKeys && p.sampleSnapshotKeys.length > 0 && (
                    <p className="mt-1 break-all">snapshot keys: {p.sampleSnapshotKeys.join(', ')}</p>
                  )}
                </details>
              )}
              {p.errors?.length > 0 && (
                <ul className="list-disc list-inside text-red-600 dark:text-red-400 mt-1">
                  {p.errors.map((e, j) => (
                    <li key={j} className="break-all">
                      {e.stage || e.errorType}（code {e.errorCode ?? '?'}）：{e.message}
                    </li>
                  ))}
                </ul>
              )}
              {p.error && (
                <p className="text-red-600 dark:text-red-400 break-all">錯誤：{p.error}</p>
              )}
            </div>
          ))}

          {pages.length === 0 && !meta && (
            <p className="text-xs text-gray-500 dark:text-gray-400">無除錯資訊。</p>
          )}

          {/* 0 筆診斷提示 */}
          {pages.some((p) => (p.rawCount ?? 0) === 0) && (
            <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 p-2 rounded">
              提示：rawCount = 0 代表資料來源端沒有回傳任何廣告。可能原因：
              國家設定與粉專投放區不符、活躍狀態設為 ACTIVE 但該粉專目前無活躍廣告、Apify actor 被封鎖、或粉專 Page ID 解析錯誤。
            </p>
          )}
          {pages.some((p) => (p.rawCount ?? 0) > 0 && (p.finalCount ?? 0) === 0) && (
            <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 p-2 rounded">
              提示：raw &gt; 0 但最終寫入 = 0，代表「抓到了但全被過濾掉」。請看「空廣告濾除」與「被移除廣告濾除」數字。
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function formatElapsed(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function ProgressPanel({ job, nowTs }) {
  const isRunning = job && job.status !== 'complete' && job.status !== 'error';
  if (!isRunning) return null;

  const startedAt = job.startedAt ? new Date(job.startedAt).getTime() : null;
  const heartbeatAt = job.lastHeartbeatAt ? new Date(job.lastHeartbeatAt).getTime() : null;
  const elapsedSec = startedAt ? Math.max(0, Math.floor((nowTs - startedAt) / 1000)) : 0;
  const sinceHeartbeatSec = heartbeatAt ? Math.max(0, Math.floor((nowTs - heartbeatAt) / 1000)) : 0;

  const currentIndex = job.currentIndex ?? 0;
  const totalPages = job.totalPages ?? 0;
  const itemsFetched = job.itemsFetched ?? 0;
  const currentPageUrl = job.currentPageUrl;

  // 超過 120 秒沒有 heartbeat：顯示卡住警示
  const stalled = heartbeatAt && sinceHeartbeatSec > 120;

  return (
    <div className="mt-3 grid grid-cols-3 gap-3 text-center">
      <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3">
        <p className="text-lg font-mono font-bold text-blue-700 dark:text-blue-300">
          {formatElapsed(elapsedSec)}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">已執行</p>
      </div>
      <div className="bg-indigo-50 dark:bg-indigo-900/20 rounded-lg p-3">
        <p className="text-lg font-mono font-bold text-indigo-700 dark:text-indigo-300">
          {totalPages > 0 ? `${currentIndex} / ${totalPages}` : '—'}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">處理中粉專</p>
      </div>
      <div className="bg-teal-50 dark:bg-teal-900/20 rounded-lg p-3">
        <p className="text-lg font-mono font-bold text-teal-700 dark:text-teal-300">
          {itemsFetched}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">本粉專已抓取</p>
      </div>
      {currentPageUrl && (
        <p className="col-span-3 text-xs text-gray-500 dark:text-gray-400 break-all text-left">
          目前：{currentPageUrl}
        </p>
      )}
      {stalled && (
        <p className="col-span-3 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 p-2 rounded text-left">
          提示：已 {sinceHeartbeatSec} 秒無更新。若超過 5 分鐘仍無進度，Apify 端可能在長時間等待分頁或被限速；可至 Run URL 確認，或重新啟動任務。
        </p>
      )}
    </div>
  );
}

export default function JobStatusCard({ job }) {
  const isRunning = job && job.status !== 'complete' && job.status !== 'error';

  // 每秒 tick，用來推進執行時長顯示
  const [nowTs, setNowTs] = useState(() => Date.now());
  useEffect(() => {
    if (!isRunning) return undefined;
    const id = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isRunning]);

  if (!job) return null;

  const statusInfo = STATUS_MAP[job.status] || { label: job.status, color: 'bg-gray-100 text-gray-600' };
  const currentStepIdx = STEPS.indexOf(job.status);
  const r = job.result;
  const isForceUpdate = r && r.forceUpdate;
  const debug = r?.debug;
  const meta = r?.meta;

  return (
    <div className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-6 mt-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">任務狀態</h3>
          {isForceUpdate && (
            <span className="text-xs bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 px-2 py-0.5 rounded">
              強制更新
            </span>
          )}
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-medium ${statusInfo.color}`}>
          {statusInfo.label}
        </span>
      </div>

      <div className="flex items-center gap-1 mb-4">
        {STEPS.map((step, i) => (
          <div
            key={step}
            className={`h-2 flex-1 rounded-full transition-colors ${
              i <= currentStepIdx
                ? (isForceUpdate ? 'bg-orange-500' : 'bg-brand')
                : 'bg-gray-200 dark:bg-gray-600'
            }`}
          />
        ))}
      </div>

      {job.progress && (
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">{job.progress}</p>
      )}

      <ProgressPanel job={job} nowTs={nowTs} />

      {job.error && (
        <p className="text-sm text-red-600 dark:text-red-400 mt-2">{job.error}</p>
      )}

      {r && (
        <div className={`mt-3 grid gap-3 text-center ${isForceUpdate ? 'grid-cols-3' : 'grid-cols-3'}`}>
          <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-3">
            <p className="text-lg font-bold text-text dark:text-dark-text">{r.total}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">總筆數</p>
          </div>
          {isForceUpdate ? (
            <div className="bg-orange-50 dark:bg-orange-900/20 rounded-lg p-3">
              <p className="text-lg font-bold text-orange-700 dark:text-orange-400">{r.updatedCount}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">已更新</p>
            </div>
          ) : (
            <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3">
              <p className="text-lg font-bold text-green-700 dark:text-green-400">{r.newCount}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">新增</p>
            </div>
          )}
          <div className="bg-yellow-50 dark:bg-yellow-900/20 rounded-lg p-3">
            <p className="text-lg font-bold text-yellow-700 dark:text-yellow-400">{isForceUpdate ? r.newCount || 0 : r.duplicateCount}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{isForceUpdate ? '新增' : '重複跳過'}</p>
          </div>
        </div>
      )}

      <DebugPanel debug={debug} meta={meta} />

      <p className="text-xs text-gray-400 dark:text-gray-500 mt-3">Job ID: {job.jobId}</p>
    </div>
  );
}
