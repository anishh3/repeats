-- Run once in the Supabase project's SQL editor.
-- One row per signed-in student, holding the whole progress file; a student reads and writes only their own row.
create table if not exists public.progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Real progress keeps at most 20 attempts per question and stays far below this cap; it stops one account filling the free plan.
  data jsonb not null check (octet_length(data::text) < 2000000),
  updated_at timestamptz not null default now()
);

alter table public.progress enable row level security;

create policy "read own progress" on public.progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own progress" on public.progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own progress" on public.progress
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own progress" on public.progress
  for delete to authenticated using ((select auth.uid()) = user_id);
