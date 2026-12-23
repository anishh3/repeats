-- Run once in the Supabase project's SQL editor.
-- One row per signed-in student, holding the whole progress file; a student reads and writes only their own row.
create table if not exists public.progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Real progress keeps at most 20 attempts per question and stays far below this cap; it stops one account filling the free plan.
  data jsonb not null check (octet_length(data::text) < 2000000),
  updated_at timestamptz not null default now()
);

alter table public.progress enable row level security;

-- Projects created since 30 May 2026 open a new public table to the API only through an explicit grant.
-- Signed-in students only: nothing is granted to anon.
grant select, insert, update, delete on public.progress to authenticated;
-- A project that exposes new tables automatically also grants anon; take it back.
revoke all on public.progress from anon;

create policy "read own progress" on public.progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own progress" on public.progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own progress" on public.progress
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own progress" on public.progress
  for delete to authenticated using ((select auth.uid()) = user_id);
