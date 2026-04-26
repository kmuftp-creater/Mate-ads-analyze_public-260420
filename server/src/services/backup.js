import { Parser } from 'json2csv';
import nodemailer from 'nodemailer';
import cron from 'node-cron';
import { getSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { encrypt, decrypt } from '../utils/crypto.js';

let scheduledTask = null;

// ==================== 資料匯出 ====================

async function exportFanPagesCsv() {
  const { data, error } = await getSupabase()
    .from('fan_pages')
    .select('*')
    .order('created_at');
  if (error) throw new Error(error.message);
  if (data.length === 0) return null;

  const parser = new Parser({
    fields: ['id', 'page_url', 'page_name', 'is_favorite', 'last_scraped_at', 'created_at'],
  });
  return parser.parse(data);
}

async function exportAdsCsv() {
  const { data, error } = await getSupabase()
    .from('ads')
    .select('*, fan_pages!inner(page_name, page_url)')
    .order('scraped_at', { ascending: false });
  if (error) throw new Error(error.message);
  if (data.length === 0) return null;

  const flat = data.map((ad) => ({
    ad_archive_id: ad.ad_archive_id,
    fan_page: ad.fan_pages?.page_name || '',
    fan_page_url: ad.fan_pages?.page_url || '',
    ad_body: ad.ad_body,
    ad_link_title: ad.ad_link_title,
    ad_link_description: ad.ad_link_description,
    ad_url: ad.ad_url,
    format: ad.format,
    media_urls: JSON.stringify(ad.media_urls),
    backup_urls: JSON.stringify(ad.backup_urls),
    start_date: ad.start_date,
    end_date: ad.end_date,
    is_active: ad.is_active,
    publisher_platforms: JSON.stringify(ad.publisher_platforms),
    scraped_at: ad.scraped_at,
  }));

  const parser = new Parser({
    fields: Object.keys(flat[0]),
  });
  return parser.parse(flat);
}

// ==================== 備份設定 CRUD ====================

export async function getBackupSettings() {
  const { data, error } = await getSupabase()
    .from('backup_settings')
    .select('*')
    .limit(1)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateBackupSettings(updates) {
  // 加密 SMTP 密碼
  if (updates.smtp_pass && updates.smtp_pass !== '***') {
    updates.smtp_pass = encrypt(updates.smtp_pass);
  }

  const settings = await getBackupSettings();
  const { data, error } = await getSupabase()
    .from('backup_settings')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', settings.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  // 重新排程
  if (updates.is_enabled !== undefined || updates.cron_expression !== undefined) {
    await setupSchedule();
  }

  return data;
}

// ==================== 備份記錄 ====================

export async function getBackupLogs(limit = 20) {
  const { data, error } = await getSupabase()
    .from('backup_logs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data;
}

async function createBackupLog(triggerType) {
  const { data, error } = await getSupabase()
    .from('backup_logs')
    .insert({ trigger_type: triggerType, status: 'running' })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

async function updateBackupLog(id, updates) {
  await getSupabase()
    .from('backup_logs')
    .update(updates)
    .eq('id', id);
}

// ==================== 寄送郵件 ====================

async function sendBackupEmail(settings, attachments) {
  if (!settings.smtp_user || !settings.smtp_pass || !settings.email_to) {
    throw new Error('SMTP 設定不完整，無法寄送備份郵件');
  }

  const transporter = nodemailer.createTransport({
    host: settings.smtp_host || 'smtp.gmail.com',
    port: settings.smtp_port || 587,
    secure: false,
    auth: {
      user: settings.smtp_user,
      pass: decrypt(settings.smtp_pass),
    },
  });

  const now = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  });

  await transporter.sendMail({
    from: `"Meta Ad Library Archive" <${settings.smtp_user}>`,
    to: settings.email_to,
    subject: `[Meta 廣告檔案庫系統] 資料備份 - ${now}`,
    html: `
      <h2>Meta 廣告檔案庫系統 - 資料備份</h2>
      <p>備份時間：${new Date().toLocaleString('zh-TW')}</p>
      <p>附件包含：</p>
      <ul>
        ${attachments.map((a) => `<li>${a.filename}（${Math.round(a.content.length / 1024)} KB）</li>`).join('')}
      </ul>
      <p>此郵件由系統自動發送。</p>
    `,
    attachments: attachments.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: 'text/csv',
    })),
  });

  logger.info(`Backup email sent to ${settings.email_to}`);
}

// ==================== 執行備份 ====================

export async function runBackup(triggerType = 'manual') {
  const log = await createBackupLog(triggerType);

  try {
    logger.info(`[backup] Starting ${triggerType} backup...`);

    const [fanPagesCsv, adsCsv] = await Promise.all([
      exportFanPagesCsv(),
      exportAdsCsv(),
    ]);

    const timestamp = new Date().toISOString().substring(0, 10);
    const attachments = [];
    let totalSize = 0;

    if (fanPagesCsv) {
      attachments.push({ filename: `fan_pages_${timestamp}.csv`, content: fanPagesCsv });
      totalSize += fanPagesCsv.length;
    }
    if (adsCsv) {
      attachments.push({ filename: `ads_${timestamp}.csv`, content: adsCsv });
      totalSize += adsCsv.length;
    }

    if (attachments.length === 0) {
      await updateBackupLog(log.id, {
        status: 'success',
        file_size_kb: 0,
        email_sent: false,
        completed_at: new Date().toISOString(),
      });
      logger.info('[backup] No data to backup');
      return { success: true, message: '資料庫為空，無需備份' };
    }

    // 寄信
    let emailSent = false;
    try {
      const settings = await getBackupSettings();
      if (settings.email_to && settings.smtp_user) {
        await sendBackupEmail(settings, attachments);
        emailSent = true;

        await getSupabase()
          .from('backup_settings')
          .update({ last_backup_at: new Date().toISOString() })
          .eq('id', settings.id);
      }
    } catch (emailErr) {
      logger.warn(`[backup] Email failed: ${emailErr.message}`);
    }

    await updateBackupLog(log.id, {
      status: 'success',
      file_name: attachments.map((a) => a.filename).join(', '),
      file_size_kb: Math.round(totalSize / 1024),
      email_sent: emailSent,
      completed_at: new Date().toISOString(),
    });

    logger.info(`[backup] Completed. Files: ${attachments.length}, Size: ${Math.round(totalSize / 1024)} KB, Email: ${emailSent}`);
    return {
      success: true,
      files: attachments.map((a) => a.filename),
      sizeKb: Math.round(totalSize / 1024),
      emailSent,
    };
  } catch (err) {
    logger.error(`[backup] Failed: ${err.message}`);
    await updateBackupLog(log.id, {
      status: 'failed',
      error_message: err.message,
      completed_at: new Date().toISOString(),
    });
    throw err;
  }
}

// ==================== 下載備份（不寄信，回傳檔案內容） ====================

export async function downloadBackup() {
  const [fanPagesCsv, adsCsv] = await Promise.all([
    exportFanPagesCsv(),
    exportAdsCsv(),
  ]);

  const timestamp = new Date().toISOString().substring(0, 10);
  const files = [];

  if (fanPagesCsv) files.push({ filename: `fan_pages_${timestamp}.csv`, content: fanPagesCsv });
  if (adsCsv) files.push({ filename: `ads_${timestamp}.csv`, content: adsCsv });

  return files;
}

// ==================== 排程管理 ====================

export async function setupSchedule() {
  // 清除舊排程
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
    logger.info('[backup] Scheduled task stopped');
  }

  try {
    const settings = await getBackupSettings();

    if (!settings.is_enabled || !settings.cron_expression) {
      logger.info('[backup] Scheduled backup is disabled');
      return;
    }

    if (!cron.validate(settings.cron_expression)) {
      logger.warn(`[backup] Invalid cron expression: ${settings.cron_expression}`);
      return;
    }

    scheduledTask = cron.schedule(settings.cron_expression, async () => {
      logger.info('[backup] Scheduled backup triggered');
      try {
        await runBackup('scheduled');
      } catch (err) {
        logger.error(`[backup] Scheduled backup failed: ${err.message}`);
      }
    });

    logger.info(`[backup] Scheduled backup enabled: ${settings.cron_expression}`);
  } catch (err) {
    logger.warn(`[backup] Could not setup schedule: ${err.message}`);
  }
}
