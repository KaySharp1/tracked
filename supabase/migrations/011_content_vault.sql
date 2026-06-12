F-- Migration 011: Content Vault

CREATE TABLE IF NOT EXISTS public.content_vault (
  id                 uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id          uuid         REFERENCES public.agencies(id)       ON DELETE CASCADE,
  model_id           uuid         REFERENCES public.models(id)         ON DELETE SET NULL,
  account_id         uuid         REFERENCES public.social_accounts(id) ON DELETE SET NULL,
  platform           text         NOT NULL CHECK (platform IN ('instagram','tiktok','reddit','twitter','youtube','threads','other')),
  content_url        text         NOT NULL,
  thumbnail_url      text,
  title              text,
  description        text,
  notes              text,
  tags               text[],
  category           text         CHECK (category IN ('Inspiration','Top Performer','Repost','Reference','Archive')),
  performance_rating integer      CHECK (performance_rating BETWEEN 1 AND 5),
  view_count         bigint,
  like_count         bigint,
  saved_by           uuid         REFERENCES public.profiles(id),
  created_at         timestamptz  DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_vault_agency_idx   ON public.content_vault(agency_id);
CREATE INDEX IF NOT EXISTS content_vault_model_idx    ON public.content_vault(model_id);
CREATE INDEX IF NOT EXISTS content_vault_platform_idx ON public.content_vault(platform);

ALTER TABLE public.content_vault ENABLE ROW LEVEL SECURITY;

CREATE POLICY "agency members can manage content vault"
  ON public.content_vault FOR ALL
  USING (
    agency_id IN (SELECT agency_id FROM public.profiles WHERE id = auth.uid())
  );
