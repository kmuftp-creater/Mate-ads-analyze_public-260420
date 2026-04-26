import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 30000,
});

// 自動帶上管理員 token（如果已登入）
api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('adminToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ==================== 管理員驗證 ====================

export async function verifyAdmin(token) {
  const { data } = await api.post('/auth/verify', { token });
  if (data.valid) {
    sessionStorage.setItem('adminToken', token);
  }
  return data.valid;
}

export function isAdminLoggedIn() {
  return !!sessionStorage.getItem('adminToken');
}

export function logoutAdmin() {
  sessionStorage.removeItem('adminToken');
}

// ==================== 粉專 ====================

export async function getFanPages() {
  const { data } = await api.get('/fanpages');
  return data.fanPages;
}

export async function createFanPage(pageUrl, pageName) {
  const { data } = await api.post('/fanpages', { pageUrl, pageName });
  return data;
}

// ==================== 爬蟲 ====================

export async function startScrape(pageUrls, options = {}) {
  const { data } = await api.post('/scrape', { pageUrls, ...options });
  return data;
}

export async function getJobStatus(jobId) {
  const { data } = await api.get(`/scrape/${jobId}`);
  return data;
}

export async function getJobHistory() {
  const { data } = await api.get('/scrape/history');
  return data.jobs;
}

// ==================== 廣告 ====================

export async function getAds(params = {}) {
  const { data } = await api.get('/sheets/ads', { params });
  return data;
}

export async function getStats(fanPageId) {
  const params = fanPageId ? { fanPageId } : {};
  const { data } = await api.get('/sheets/stats', { params });
  return data;
}

export default api;
