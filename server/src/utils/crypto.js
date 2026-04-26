import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { config } from '../config/env.js';

const ALGORITHM = 'aes-256-cbc';

function getKey() {
  const key = config.encryptionKey || '';
  // 確保 key 為 32 bytes
  return Buffer.from(key.padEnd(32, '0').substring(0, 32));
}

/**
 * 加密文字。回傳格式：iv:encrypted（hex 編碼）
 */
export function encrypt(text) {
  if (!text) return '';
  if (!config.encryptionKey) return text; // 沒設定加密金鑰就不加密

  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return `${iv.toString('hex')}:${encrypted}`;
}

/**
 * 解密文字。接受格式：iv:encrypted（hex 編碼）
 */
export function decrypt(encryptedText) {
  if (!encryptedText) return '';
  if (!config.encryptionKey) return encryptedText;

  // 如果不是加密格式（沒有冒號分隔），直接回傳原文（向下相容舊資料）
  if (!encryptedText.includes(':')) return encryptedText;

  try {
    const [ivHex, encrypted] = encryptedText.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const decipher = createDecipheriv(ALGORITHM, getKey(), iv);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    // 解密失敗，可能是未加密的舊資料
    return encryptedText;
  }
}
