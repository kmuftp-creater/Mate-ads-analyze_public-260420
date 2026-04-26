import { google } from 'googleapis';
import { readFileSync } from 'fs';
import { config } from './env.js';

let auth = null;

export function getGoogleAuth() {
  if (auth) return auth;

  let credentials;

  if (config.googleServiceAccountKeyJson) {
    credentials = JSON.parse(config.googleServiceAccountKeyJson);
  } else if (config.googleServiceAccountKeyPath) {
    const raw = readFileSync(config.googleServiceAccountKeyPath, 'utf-8');
    credentials = JSON.parse(raw);
  } else {
    throw new Error('No Google service account credentials configured. Set GOOGLE_SERVICE_ACCOUNT_KEY_PATH or GOOGLE_SERVICE_ACCOUNT_KEY_JSON.');
  }

  auth = new google.auth.GoogleAuth({
    credentials,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
    ],
  });

  return auth;
}

export function getSheetsClient() {
  return google.sheets({ version: 'v4', auth: getGoogleAuth() });
}

export function getDriveClient() {
  return google.drive({ version: 'v3', auth: getGoogleAuth() });
}
