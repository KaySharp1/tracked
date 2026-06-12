-- Track per-day post counts per account for the posting calendar
CREATE TABLE IF NOT EXISTS account_post_dates (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references social_accounts(id) on delete cascade,
  post_date date not null,
  post_count integer default 1,
  platform text,
  created_at timestamptz default now(),
  UNIQUE(account_id, post_date)
);

CREATE INDEX IF NOT EXISTS idx_account_post_dates_account ON account_post_dates(account_id);
