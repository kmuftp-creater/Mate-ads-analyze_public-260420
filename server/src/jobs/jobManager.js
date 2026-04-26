import { v4 as uuidv4 } from 'uuid';

const jobs = new Map();

export function createJob() {
  const jobId = uuidv4();
  const now = new Date().toISOString();
  const job = {
    jobId,
    status: 'pending',
    progress: '',
    message: '',
    result: null,
    error: null,
    // 進度追蹤欄位（供前端 JobStatusCard 顯示執行時長與處理進度）
    startedAt: now,
    lastHeartbeatAt: now,
    currentIndex: 0,        // 當前處理到第幾個粉專（1-based，0 表示尚未開始）
    totalPages: 0,          // 本次任務共要處理幾個粉專
    currentPageUrl: null,   // 當前處理中的粉專 URL
    itemsFetched: 0,        // 當前粉專已抓到的筆數
    stage: null,            // 細部階段：scraping / deduplicating / writing / backing_up_media
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(jobId, job);
  return job;
}

export function updateJob(jobId, updates) {
  const job = jobs.get(jobId);
  if (!job) return null;

  const now = new Date().toISOString();
  Object.assign(job, updates, {
    updatedAt: now,
    lastHeartbeatAt: now, // 每次 updateJob 都更新心跳，前端可判斷任務是否卡住
  });
  return job;
}

export function getJob(jobId) {
  return jobs.get(jobId) || null;
}

export function listJobs(limit = 20) {
  const all = Array.from(jobs.values());
  all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return all.slice(0, limit);
}
