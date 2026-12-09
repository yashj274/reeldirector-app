-- Product analytics for the admin dashboard (backend/analytics.py).
-- Paste into the Supabase SQL Editor once. Only the backend (service role) reads or
-- writes this table; the app sends events through POST /api/events.
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete cascade,
  session_id text not null default '',
  platform text not null default 'web',
  name text not null,
  props jsonb not null default '{}'::jsonb,
  ms integer,
  ok boolean
);

create index if not exists app_events_at_idx on public.app_events (at desc);
create index if not exists app_events_user_at_idx on public.app_events (user_id, at desc);

alter table public.app_events enable row level security;
-- No policies: app users cannot read or write it directly.

-- Keep 90 days of events (run now and then, or schedule with pg_cron):
-- delete from public.app_events where at < now() - interval '90 days';
