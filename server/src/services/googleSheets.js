import { getSheetsClient } from '../config/google.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

const HEADERS = [
  'ad_id', 'page_name', 'page_url', 'ad_body', 'ad_link_title',
  'ad_link_description', 'ad_url', 'format', 'media_urls',
  'drive_backup_urls', 'start_date', 'end_date', 'is_active',
  'scraped_at',
];

function sheetRange(range) {
  return `${config.googleSheetName}!${range}`;
}

export async function ensureHeaders() {
  const sheets = getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: config.googleSheetId,
    range: sheetRange('A1:O1'),
  });

  if (!res.data.values || res.data.values.length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: config.googleSheetId,
      range: sheetRange('A1:O1'),
      valueInputOption: 'RAW',
      requestBody: { values: [HEADERS] },
    });
    logger.info('Sheet headers initialized');
  }
}

export async function getAllAds() {
  const sheets = getSheetsClient();
  await ensureHeaders();

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: config.googleSheetId,
    range: sheetRange('A2:O'),
  });

  const rows = res.data.values || [];
  return rows.map((row) => {
    const obj = {};
    HEADERS.forEach((h, i) => {
      obj[h] = row[i] || '';
    });
    return obj;
  });
}

export async function getAdBodies() {
  const sheets = getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: config.googleSheetId,
    range: sheetRange('D2:D'),
  });

  const rows = res.data.values || [];
  return rows.map((r) => r[0] || '');
}

export async function appendAds(ads) {
  const sheets = getSheetsClient();
  await ensureHeaders();

  // 先取得目前有幾行，算出新資料的起始行號
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: config.googleSheetId,
    range: sheetRange('A:A'),
  });
  const startRow = (existing.data.values ? existing.data.values.length : 1) + 1;

  const rows = ads.map((ad) => HEADERS.map((h) => ad[h] || ''));

  await sheets.spreadsheets.values.append({
    spreadsheetId: config.googleSheetId,
    range: sheetRange('A:O'),
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });

  logger.info(`Appended ${rows.length} rows to sheet (starting row ${startRow})`);
  return startRow;
}

export async function updateCell(row, col, value) {
  const sheets = getSheetsClient();
  const cell = `${col}${row}`;

  await sheets.spreadsheets.values.update({
    spreadsheetId: config.googleSheetId,
    range: sheetRange(cell),
    valueInputOption: 'RAW',
    requestBody: { values: [[value]] },
  });
}

export async function getStats() {
  const ads = await getAllAds();

  const formatCounts = {};
  const hookCounts = {};
  let activeCount = 0;
  const pageSet = new Set();

  ads.forEach((ad) => {
    formatCounts[ad.format] = (formatCounts[ad.format] || 0) + 1;

    if (ad.is_active === 'true') activeCount++;
    if (ad.page_name) pageSet.add(ad.page_name);

    const body = (ad.ad_body || '').trim();
    if (body) {
      const firstLine = body.split('\n')[0].trim();
      if (firstLine.length > 0 && firstLine.length <= 200) {
        hookCounts[firstLine] = (hookCounts[firstLine] || 0) + 1;
      }
    }
  });

  const topHooks = Object.entries(hookCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([hook, count]) => ({ hook, count }));

  const formatDistribution = Object.entries(formatCounts).map(([format, count]) => ({
    format,
    count,
  }));

  return {
    totalAds: ads.length,
    activeAds: activeCount,
    pagesTracked: pageSet.size,
    formatDistribution,
    topHooks,
  };
}
