-- Add proxy and content folder support to social_accounts
ALTER TABLE social_accounts ADD COLUMN IF NOT EXISTS proxy_address text;
ALTER TABLE social_accounts ADD COLUMN IF NOT EXISTS proxy_label text;
ALTER TABLE social_accounts ADD COLUMN IF NOT EXISTS content_folder_url text;
ALTER TABLE social_accounts ADD COLUMN IF NOT EXISTS content_folder_type text;
