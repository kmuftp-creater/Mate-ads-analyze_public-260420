import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../.env') });

const required = [
  'APIFY_TOKEN',
  'SUPABASE_URL',
  'SUPABASE_KEY',
  'ADMIN_TOKEN',
  'ENCRYPTION_KEY',
];

const missing = required.filter((key) => !process.env[key]);

if (missing.length > 0 && process.env.NODE_ENV !== 'development') {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}

if (missing.length > 0) {
  console.warn(`[WARN] Missing env vars (dev mode): ${missing.join(', ')}`);
}

// Meta API 預設參數（可被 request body 覆寫）
const defaultCountries = (process.env.META_DEFAULT_COUNTRIES || 'TW')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  nodeEnv: process.env.NODE_ENV || 'development',

  apifyToken: process.env.APIFY_TOKEN || '',
  apifyActorId: process.env.APIFY_ACTOR_ID || 'curious_coder/facebook-ads-library-scraper',

  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseKey: process.env.SUPABASE_KEY || '',

  adminToken: process.env.ADMIN_TOKEN || '',
  encryptionKey: process.env.ENCRYPTION_KEY || '',

  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',

  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  // Meta Ad Library API 預設設定
  metaGraphVersion: process.env.META_GRAPH_VERSION || 'v25.0',
  metaDefaultCountries: defaultCountries,                                 // ['TW']
  metaDefaultActiveStatus: process.env.META_DEFAULT_ACTIVE_STATUS || 'ACTIVE',
  metaMaxAdsPerPage: parseInt(process.env.META_MAX_ADS_PER_PAGE || '500', 10),
};
