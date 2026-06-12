-- Add revenue platform fields to social_accounts
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS monthly_revenue numeric(10,2);

-- Also ensure subscribers_count exists (added in 006, but safe to repeat)
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS subscribers_count bigint;
