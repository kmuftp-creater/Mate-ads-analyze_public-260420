import { useState, useEffect, useCallback } from 'react';
import { getAds } from '../api/client';

export function useAds(initialParams = {}) {
  const [ads, setAds] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [params, setParams] = useState(initialParams);

  const fetchAds = useCallback(async (p) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAds(p || params);
      setAds(data.ads);
      setPagination(data.pagination);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    fetchAds();
  }, [fetchAds]);

  const updateParams = (newParams) => {
    const merged = { ...params, ...newParams, page: newParams.page || 1 };
    setParams(merged);
  };

  return { ads, pagination, loading, error, updateParams, refresh: fetchAds };
}
