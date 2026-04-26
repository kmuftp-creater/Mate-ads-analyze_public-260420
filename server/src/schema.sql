-- ============================================================
-- Meta 廣告檔案庫系統 - Supabase Schema
-- 在 Supabase Dashboard -> SQL Editor 中執行此腳本（一次性完整執行）
-- ============================================================

-- 1. 使用者表（Google OAuth 登入，管理員審核）
CREATE TABLE users (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'pending' CHECK (role IN ('pending', 'member', 'admin')),
  google_id TEXT UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. 粉專群組表
CREATE TABLE fan_page_groups (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. 粉專表
CREATE TABLE fan_pages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  page_url TEXT NOT NULL UNIQUE,
  page_name TEXT,
  fb_page_name TEXT,
  numeric_page_id TEXT,
  group_id UUID REFERENCES fan_page_groups(id) ON DELETE SET NULL,
  is_favorite BOOLEAN DEFAULT false,
  favorite_tags JSONB DEFAULT '[]',
  last_scraped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 最愛分類表（可自訂多種最愛標籤）
CREATE TABLE favorite_tags (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT DEFAULT '#3B82F6',
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. 廣告表
CREATE TABLE ads (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  fan_page_id UUID REFERENCES fan_pages(id) ON DELETE CASCADE,
  ad_archive_id TEXT NOT NULL,
  page_name TEXT,
  ad_body TEXT,
  ad_link_title TEXT,
  ad_link_description TEXT,
  cta_text TEXT,
  display_url TEXT,
  ad_url TEXT,
  format TEXT DEFAULT 'image',
  media_urls JSONB DEFAULT '[]',
  backup_urls JSONB DEFAULT '[]',
  start_date DATE,
  end_date DATE,
  is_active BOOLEAN DEFAULT true,
  publisher_platforms JSONB DEFAULT '[]',
  scraped_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(fan_page_id, ad_archive_id)
);

-- 5. Apify 帳號表（多組 Token 輪替）
CREATE TABLE apify_accounts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  label TEXT NOT NULL,
  token TEXT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  monthly_usage NUMERIC DEFAULT 0,
  monthly_limit NUMERIC DEFAULT 5.00,
  last_used_at TIMESTAMPTZ,
  last_reset_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. API 金鑰表（支援同一 provider 多組 key 輪替）
CREATE TABLE api_keys (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('cloudinary', 'meta')),
  label TEXT,
  api_key TEXT NOT NULL,
  api_secret TEXT,
  extra_config JSONB DEFAULT '{}',
  is_active BOOLEAN DEFAULT true,
  fail_count INT DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  last_failed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. 備份設定表
CREATE TABLE backup_settings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  is_enabled BOOLEAN DEFAULT false,
  cron_expression TEXT DEFAULT '0 3 * * 1',
  email_to TEXT,
  smtp_host TEXT DEFAULT 'smtp.gmail.com',
  smtp_port INT DEFAULT 587,
  smtp_user TEXT,
  smtp_pass TEXT,
  last_backup_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. 備份記錄表
CREATE TABLE backup_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'scheduled')),
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'failed')),
  file_name TEXT,
  file_size_kb INT,
  email_sent BOOLEAN DEFAULT false,
  error_message TEXT,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- 初始化一筆預設備份設定
INSERT INTO backup_settings (id) VALUES (gen_random_uuid());

-- 索引
CREATE INDEX idx_ads_fan_page_id ON ads(fan_page_id);
CREATE INDEX idx_ads_ad_archive_id ON ads(ad_archive_id);
CREATE INDEX idx_ads_start_date ON ads(start_date);
CREATE INDEX idx_ads_format ON ads(format);
CREATE INDEX idx_ads_scraped_at ON ads(scraped_at);
CREATE INDEX idx_fan_pages_group_id ON fan_pages(group_id);
CREATE INDEX idx_fan_pages_is_favorite ON fan_pages(is_favorite);

-- RLS
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE fan_page_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE fan_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ads ENABLE ROW LEVEL SECURITY;
ALTER TABLE apify_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE favorite_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "full_access_users" ON users FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_groups" ON fan_page_groups FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_favorite_tags" ON favorite_tags FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_fan_pages" ON fan_pages FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_ads" ON ads FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_apify" ON apify_accounts FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_api_keys" ON api_keys FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_backup_settings" ON backup_settings FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "full_access_backup_logs" ON backup_logs FOR ALL USING (true) WITH CHECK (true);
