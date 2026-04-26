import { Router } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import {
  getBackupSettings,
  updateBackupSettings,
  getBackupLogs,
  runBackup,
  downloadBackup,
} from '../services/backup.js';

const router = Router();
router.use(requireAdmin);

// 取得備份設定
router.get('/settings', async (req, res, next) => {
  try {
    const settings = await getBackupSettings();
    // 遮蔽 SMTP 密碼
    res.json({
      ...settings,
      smtp_pass: settings.smtp_pass ? '***' : '',
    });
  } catch (err) { next(err); }
});

// 更新備份設定
router.patch('/settings', async (req, res, next) => {
  try {
    const {
      is_enabled, cron_expression, email_to,
      smtp_host, smtp_port, smtp_user, smtp_pass,
    } = req.body;

    const updates = {};
    if (is_enabled !== undefined) updates.is_enabled = is_enabled;
    if (cron_expression !== undefined) updates.cron_expression = cron_expression;
    if (email_to !== undefined) updates.email_to = email_to;
    if (smtp_host !== undefined) updates.smtp_host = smtp_host;
    if (smtp_port !== undefined) updates.smtp_port = smtp_port;
    if (smtp_user !== undefined) updates.smtp_user = smtp_user;
    if (smtp_pass !== undefined && smtp_pass !== '***') updates.smtp_pass = smtp_pass;

    const result = await updateBackupSettings(updates);
    res.json(result);
  } catch (err) { next(err); }
});

// 備份記錄
router.get('/logs', async (req, res, next) => {
  try {
    const logs = await getBackupLogs();
    res.json({ logs });
  } catch (err) { next(err); }
});

// 一鍵備份（立即執行 + 寄信）
router.post('/run', async (req, res, next) => {
  try {
    const result = await runBackup('manual');
    res.json(result);
  } catch (err) { next(err); }
});

// 下載備份 CSV（不寄信，直接回傳）
router.get('/download', async (req, res, next) => {
  try {
    const files = await downloadBackup();
    if (files.length === 0) {
      return res.status(404).json({ error: { message: '資料庫為空，無資料可匯出' } });
    }

    // 只有一個檔案時直接回傳 CSV
    if (files.length === 1) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${files[0].filename}"`);
      return res.send('\uFEFF' + files[0].content); // BOM for Excel
    }

    // 多個檔案時回傳 JSON，各檔案 base64 編碼
    res.json({
      files: files.map((f) => ({
        filename: f.filename,
        content: Buffer.from('\uFEFF' + f.content).toString('base64'),
        sizeKb: Math.round(f.content.length / 1024),
      })),
    });
  } catch (err) { next(err); }
});

export default router;
