import { useState, useEffect, useContext } from 'react';
import { getFanPages } from '../api/client';
import { JobContext } from '../contexts/JobContext';

export function useFanPages() {
  const [fanPages, setFanPages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // 訂閱全域 job 完成事件；若 Provider 未包住則 ctx 為 null
  const ctx = useContext(JobContext);
  const jobCompletedAt = ctx?.jobCompletedAt ?? 0;

  const refresh = async () => {
    setLoading(true);
    try {
      const data = await getFanPages();
      setFanPages(data);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { refresh(); }, []);

  // 任務完成後自動刷新粉專列表（含 last_scraped_at）
  useEffect(() => {
    if (jobCompletedAt > 0) refresh();
  }, [jobCompletedAt]);

  return { fanPages, loading, error, refresh };
}
