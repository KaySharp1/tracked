-- Subreddit list per social_account (Reddit accounts primarily)
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS subreddits text[] DEFAULT '{}';
