import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config/env.js';
import { logger } from './utils/logger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { initDatabase } from './services/database.js';
import scraperRoutes from './routes/scraper.js';
import sheetsRoutes from './routes/sheets.js';
import fanpagesRoutes from './routes/fanpages.js';
import apifyAccountsRoutes from './routes/apifyAccounts.js';
import apiKeysRoutes from './routes/apiKeys.js';
import backupRoutes from './routes/backup.js';
import { setupSchedule } from './services/backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(cors({ origin: config.corsOrigin }));
app.use(express.json());

app.use((req, res, next) => {
  logger.debug(`${req.method} ${req.path}`);
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 管理員登入驗證端點
app.post('/api/auth/verify', (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ valid: false });
  if (token === config.adminToken) {
    return res.json({ valid: true });
  }
  return res.status(401).json({ valid: false, error: { message: '密碼錯誤' } });
});

app.use('/api/scrape', scraperRoutes);
app.use('/api/sheets', sheetsRoutes);
app.use('/api/fanpages', fanpagesRoutes);
app.use('/api/apify-accounts', apifyAccountsRoutes);
app.use('/api/api-keys', apiKeysRoutes);
app.use('/api/backup', backupRoutes);

if (config.nodeEnv === 'production') {
  const clientDist = path.join(__dirname, '../../client/dist');
  app.use(express.static(clientDist));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use(errorHandler);

async function start() {
  const dbReady = await initDatabase();
  if (!dbReady) {
    logger.warn('Database not ready. Server will start but some features may not work.');
  }
  // 初始化備份排程
  if (dbReady) {
    await setupSchedule();
  }

  app.listen(config.port, '0.0.0.0', () => {
    logger.info(`Server running on port ${config.port} (${config.nodeEnv})`);
    logger.info(`Local:   http://localhost:${config.port}`);
    logger.info(`Network: http://0.0.0.0:${config.port} (use your LAN IP)`);
  });
}

start();
