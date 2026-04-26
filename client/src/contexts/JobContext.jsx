import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { getJobStatus } from '../api/client';

export const JobContext = createContext(null);

/**
 * 全域任務狀態管理
 *
 * 1. 任務輪詢不受切頁影響（Provider 在 Layout 層級，路由切換不會 unmount）。
 * 2. 任務完成時，jobCompletedAt 會被更新為時間戳，訂閱者（例如 useFanPages）可用來觸發 refresh。
 */
export function JobProvider({ children }) {
  const [currentJobId, setCurrentJobIdState] = useState(() => {
    return sessionStorage.getItem('currentJobId') || null;
  });
  const [job, setJob] = useState(() => {
    const cached = sessionStorage.getItem('currentJobData');
    if (cached) {
      try { return JSON.parse(cached); } catch { /* ignore */ }
    }
    return null;
  });
  const [error, setError] = useState(null);
  const [jobCompletedAt, setJobCompletedAt] = useState(0);
  const intervalRef = useRef(null);

  // 勾選的粉專：提升到全域，切換路由不會遺失。F5 重整由初始化邏輯判斷清除
  const [selectedPages, setSelectedPagesState] = useState(() => {
    try {
      const navEntries = performance.getEntriesByType('navigation');
      const isReload = navEntries.length > 0 && navEntries[0].type === 'reload';
      if (isReload) {
        sessionStorage.removeItem('selectedPages');
        return [];
      }
      return JSON.parse(sessionStorage.getItem('selectedPages')) || [];
    } catch { return []; }
  });

  const setSelectedPages = useCallback((next) => {
    setSelectedPagesState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      try { sessionStorage.setItem('selectedPages', JSON.stringify(value)); } catch { /* ignore */ }
      return value;
    });
  }, []);

  const setCurrentJobId = useCallback((jobId) => {
    setCurrentJobIdState(jobId);
    if (jobId) sessionStorage.setItem('currentJobId', jobId);
    else sessionStorage.removeItem('currentJobId');
  }, []);

  const saveJob = useCallback((data) => {
    setJob(data);
    try { sessionStorage.setItem('currentJobData', JSON.stringify(data)); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!currentJobId) {
      setJob(null);
      return;
    }

    let cancelled = false;

    const poll = async () => {
      try {
        const data = await getJobStatus(currentJobId);
        if (cancelled) return;
        saveJob(data);

        if (data.status === 'complete' || data.status === 'error') {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
          sessionStorage.removeItem('currentJobId');
          // 保留 jobData 讓結果可見，10 分鐘後清除
          setTimeout(() => sessionStorage.removeItem('currentJobData'), 600000);
          // 觸發全域資料刷新（粉專列表、儀表板等）
          setJobCompletedAt(Date.now());
        }
      } catch (err) {
        if (cancelled) return;
        // 404：後端找不到這筆 job（通常是後端重啟後 sessionStorage 殘留的孤兒 jobId）
        // 主動清掉 sessionStorage，避免下次 F5 又撿回來
        const status = err.response?.status;
        if (status === 404) {
          sessionStorage.removeItem('currentJobId');
          sessionStorage.removeItem('currentJobData');
          setCurrentJobIdState(null);
          setJob(null);
        } else {
          setError(err.message);
        }
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };

    poll();
    intervalRef.current = setInterval(poll, 3000);

    return () => {
      cancelled = true;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [currentJobId, saveJob]);

  const value = {
    currentJobId,
    setCurrentJobId,
    job,
    error,
    jobCompletedAt,
    isRunning: job && job.status !== 'complete' && job.status !== 'error',
    selectedPages,
    setSelectedPages,
  };

  return <JobContext.Provider value={value}>{children}</JobContext.Provider>;
}

export function useJob() {
  const ctx = useContext(JobContext);
  if (!ctx) throw new Error('useJob must be used within JobProvider');
  return ctx;
}
