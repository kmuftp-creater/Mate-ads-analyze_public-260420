import { config } from '../config/env.js';

/**
 * 管理員驗證 middleware。
 * 需要在請求 Header 中帶上 Authorization: Bearer <ADMIN_TOKEN>
 * 用於保護敏感 API（設定頁面的 Apify 帳號、API 金鑰、備份設定等）
 */
export function requireAdmin(req, res, next) {
  // 開發模式且沒設定 ADMIN_TOKEN 時跳過驗證
  if (!config.adminToken && config.nodeEnv === 'development') {
    return next();
  }

  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ error: { message: '需要管理員驗證。請在設定頁面登入。' } });
  }

  const token = authHeader.replace('Bearer ', '');

  if (token !== config.adminToken) {
    return res.status(403).json({ error: { message: '管理員密碼錯誤。' } });
  }

  next();
}
