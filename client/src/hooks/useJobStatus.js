import { useState, useEffect, useRef, useCallback } from 'react';
import { getJobStatus } from '../api/client';

export function useJobStatus(jobId) {
  const [job, setJob] = useState(() => {
    // 從 sessionStorage 讀取上次的 job 狀態，避免切換頁面時閃白
    if (jobId) {
      const cached = sessionStorage.getItem('currentJobData');
      if (cached) {
        try { return JSON.parse(cached); } catch {}
      }
    }
    return null;
  });
  const [error, setError] = useState(null);
  const intervalRef = useRef(null);

  const saveJob = useCallback((data) => {
    setJob(data);
    sessionStorage.setItem('currentJobData', JSON.stringify(data));
  }, []);

  useEffect(() => {
    if (!jobId) {
      setJob(null);
      return;
    }

    const poll = async () => {
      try {
        const data = await getJobStatus(jobId);
        saveJob(data);

        if (data.status === 'complete' || data.status === 'error') {
          clearInterval(intervalRef.current);
          sessionStorage.removeItem('currentJobId');
          // 保留 jobData 讓結果可見，10 分鐘後清除
          setTimeout(() => sessionStorage.removeItem('currentJobData'), 600000);
        }
      } catch (err) {
        setError(err.message);
        clearInterval(intervalRef.current);
      }
    };

    poll(); // 立即執行一次
    intervalRef.current = setInterval(poll, 3000);

    return () => clearInterval(intervalRef.current);
  }, [jobId, saveJob]);

  return { job, error };
}
