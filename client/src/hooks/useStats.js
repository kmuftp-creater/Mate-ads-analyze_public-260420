import { useState, useEffect, useContext } from 'react';
import { getStats } from '../api/client';
import { JobContext } from '../contexts/JobContext';

export function useStats() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const ctx = useContext(JobContext);
  const jobCompletedAt = ctx?.jobCompletedAt ?? 0;

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getStats();
      setStats(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (jobCompletedAt > 0) refresh();
  }, [jobCompletedAt]);

  return { stats, loading, error, refresh };
}
