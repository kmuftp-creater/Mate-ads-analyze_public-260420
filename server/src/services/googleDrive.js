import { Readable } from 'stream';
import { getDriveClient } from '../config/google.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

export { startMediaBackupPipeline } from './mediaDownloader.js';

export async function uploadBuffer(buffer, fileName, mimeType) {
  const drive = getDriveClient();

  const bufferStream = new Readable();
  bufferStream.push(buffer);
  bufferStream.push(null);

  // 上傳檔案，擁有者先設為服務帳號
  const res = await drive.files.create({
    requestBody: {
      name: fileName,
      parents: [config.googleDriveFolderId],
    },
    media: {
      mimeType,
      body: bufferStream,
    },
    supportsAllDrives: true,
    fields: 'id',
  });

  const fileId = res.data.id;

  // 將擁有權轉移給使用者的個人帳號（解決服務帳號無儲存配額的問題）
  if (config.googleDriveOwnerEmail) {
    await drive.permissions.create({
      fileId,
      supportsAllDrives: true,
      transferOwnership: true,
      requestBody: {
        role: 'owner',
        type: 'user',
        emailAddress: config.googleDriveOwnerEmail,
      },
    });
  }

  // 設定為任何人可檢視
  await drive.permissions.create({
    fileId,
    supportsAllDrives: true,
    requestBody: {
      role: 'reader',
      type: 'anyone',
    },
  });

  const link = `https://drive.google.com/file/d/${fileId}/view`;
  logger.info(`Uploaded ${fileName} -> ${link}`);
  return link;
}
