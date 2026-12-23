-- Prorab: one row per account, readable and writable only by its owner.
-- Run once in the SQL Editor of your Supabase project. Running it again is safe.
create table if not exists public.prorab (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null,
  rev bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.prorab enable row level security;
drop policy if exists "owner only" on public.prorab;
create policy "owner only" on public.prorab for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.prorab from anon;
grant select, insert, update, delete on public.prorab to authenticated;

-- A scheduled job calls this so that a free project is not paused. It reveals nothing but the time.
create or replace function public.prorab_ping() returns timestamptz
  language sql stable set search_path = '' as 'select pg_catalog.now()';
grant execute on function public.prorab_ping() to anon, authenticated;
notify pgrst, 'reload schema';
