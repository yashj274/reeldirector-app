-- AI reference library (AI Studio).
-- Paste this whole file into Supabase → SQL Editor → Run. Safe to run more than once.
--
-- Stores structured breakdowns of professional reels (hook, shot pattern, pacing,
-- why it works). The backend reads it with the service-role key; app users never
-- read or write it directly, so RLS is on with no policies.

create table if not exists public.reel_references (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  source text not null default 'curated'
    check (source in ('curated', 'upload', 'pexels', 'instagram', 'user')),
  source_url text,
  source_id text,
  title text not null,
  category text not null default 'social_media',
  style text not null default 'cinematic',
  mood text not null default 'Cinematic',
  duration_seconds numeric not null default 15,
  shot_count integer not null default 0,
  breakdown jsonb not null default '{}'::jsonb,
  tags text[] not null default '{}',
  metrics jsonb not null default '{}'::jsonb,
  notes text not null default '',
  thumbnail_url text,
  active boolean not null default true,
  uses integer not null default 0,
  last_used_at timestamptz
);

create index if not exists reel_references_category_idx on public.reel_references (category) where active;
-- NULL source_ids never clash, so curated and uploaded references are unaffected.
create unique index if not exists reel_references_source_id_idx on public.reel_references (source, source_id);

alter table public.reel_references enable row level security;
revoke all on public.reel_references from anon, authenticated;

-- Counts one use of each reference id by a storyboard (called by the backend).
create or replace function public.reel_references_mark_used(ref_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.reel_references
     set uses = uses + 1, last_used_at = now()
   where id = any(ref_ids);
$$;

revoke all on function public.reel_references_mark_used(uuid[]) from public, anon, authenticated;
grant execute on function public.reel_references_mark_used(uuid[]) to service_role;
